import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { StemEngine, StemProgress, StemStatus } from '@/shared/model';
import { STEMS, type StemName, type StemQuality } from '@/shared/types';

declare const __PROJECT_DIR__: string;

type Event =
  | { event: 'ready'; engine: 'gpu' | 'cpu'; device: string }
  | { event: 'progress'; id: string; progress: number }
  | { event: 'note'; id: string; message: string }
  | { event: 'done'; id: string }
  | { event: 'failed'; id: string; message: string };

const IDLE_MS = 60_000;

/** Runs the Python separator when it is there, and keeps the finished parts on disk within a size limit. */
export class Stems {
  private child: ChildProcessWithoutNullStreams | null = null;
  private engine: StemEngine;
  private started: Promise<void> | null = null;
  private current: { id: string; done: () => void; fail: (error: Error) => void } | null = null;
  private idle: NodeJS.Timeout | null = null;
  private readonly cache: string;
  private readonly python: string | null;

  constructor(folder: string, private readonly limitGb: () => number, private readonly onProgress: (p: StemProgress) => void) {
    this.cache = join(folder, 'stems');
    mkdirSync(this.cache, { recursive: true });
    const home = process.env.VIBE_DJ_PYTHON ?? join(__PROJECT_DIR__, 'python');
    const ready = existsSync(join(home, '.venv/Scripts/python.exe')) && existsSync(join(home, 'separate.py')) && existsSync(join(home, 'models/hub'));
    this.python = ready ? home : null;
    this.engine = ready ? { kind: 'gpu', device: 'not started yet' } : { kind: 'rough', reason: 'The stem separator is not installed.' };
  }

  status(): StemStatus {
    const ready: Record<string, StemQuality> = {};
    let cacheBytes = 0;
    for (const entry of this.entries()) { ready[entry.id] = entry.quality; cacheBytes += entry.bytes; }
    return { engine: this.engine, cacheBytes, ready };
  }

  /** Path of one finished part, and a note that it was used today. */
  file(id: string, stem: string): string | null {
    if (!/^[\w-]+$/.test(id) || !(STEMS as readonly string[]).includes(stem)) return null;
    for (const type of ['flac', 'wav']) {
      const path = join(this.cache, id, `${stem}.${type}`);
      if (existsSync(path)) { const now = new Date(); utimesSync(join(this.cache, id), now, now); return path; }
    }
    return null;
  }

  private entries(): { id: string; bytes: number; used: number; quality: StemQuality }[] {
    return readdirSync(this.cache, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => {
      const folder = join(this.cache, d.name);
      const files = readdirSync(folder);
      if (!STEMS.every((s) => files.some((f) => f === `${s}.flac` || f === `${s}.wav`)) || existsSync(join(folder, 'unfinished'))) return [];
      return [{ id: d.name, bytes: files.reduce((sum, f) => sum + statSync(join(folder, f)).size, 0), used: statSync(folder).mtimeMs, quality: files.includes('rough') ? 'rough' as const : 'separated' as const }];
    });
  }

  /** Clear the parts that were not used for the longest time until the cache fits again. */
  trim(keep?: string): void {
    const limit = this.limitGb() * 1e9;
    const list = this.entries().sort((a, b) => a.used - b.used);
    let total = list.reduce((sum, e) => sum + e.bytes, 0);
    for (const entry of list) {
      if (total <= limit) break;
      if (entry.id === keep) continue;
      rmSync(join(this.cache, entry.id), { recursive: true, force: true });
      total -= entry.bytes;
    }
  }

  private start(): Promise<void> {
    if (!this.python) return Promise.reject(new Error('The stem separator is not installed.'));
    if (this.started) return this.started;
    const home = this.python;
    this.started = new Promise<void>((ready, failed) => {
      const child = spawn(join(home, '.venv/Scripts/python.exe'), [join(home, 'separate.py')], {
        cwd: home, windowsHide: true,
        env: { ...process.env, HF_HOME: join(home, 'models'), HF_HUB_OFFLINE: '1', PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' },
      });
      this.child = child;
      // The desk always comes first.
      if (child.pid) try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* it still works at normal priority */ }
      let trouble = '';
      child.stderr.on('data', (d: Buffer) => { trouble = (trouble + d.toString()).slice(-2000); });
      createInterface({ input: child.stdout }).on('line', (line) => {
        let event: Event;
        try { event = JSON.parse(line) as Event; } catch { return; }
        if (event.event === 'ready') { this.engine = { kind: event.engine, device: event.device }; ready(); } else this.handle(event);
      });
      const ended = (): void => {
        if (this.child !== child) return;
        this.child = null;
        this.started = null;
        const reason = trouble.trim().split('\n').at(-1) ?? 'It stopped.';
        failed(new Error(reason));
        this.current?.fail(new Error(reason));
        this.current = null;
      };
      child.on('error', ended);
      child.on('close', ended);
    });
    this.started.catch(() => { this.engine = { kind: 'rough', reason: 'The stem separator could not start.' }; });
    return this.started;
  }

  private handle(event: Exclude<Event, { event: 'ready' }>): void {
    if (this.current?.id !== event.id) return;
    if (event.event === 'progress') this.onProgress({ trackId: event.id, progress: event.progress, note: '' });
    else if (event.event === 'note') this.onProgress({ trackId: event.id, progress: 0, note: event.message });
    else if (event.event === 'done') { this.current.done(); this.current = null; } else { this.current.fail(new Error(event.message)); this.current = null; }
  }

  async separate(id: string, pcm: Uint8Array): Promise<void> {
    if (!/^[\w-]+$/.test(id)) throw new Error('That track cannot be separated.');
    if (this.current) throw new Error('Another track is being separated.');
    if (this.idle) clearTimeout(this.idle);
    await this.start();
    // What the song already has stays until the new parts are complete.
    const out = join(this.cache, `${id}.new`);
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'unfinished'), '');
    const input = join(this.cache, `${id}.pcm`);
    writeFileSync(input, pcm);
    try {
      await new Promise<void>((done, fail) => {
        this.current = { id, done, fail };
        this.child!.stdin.write(`${JSON.stringify({ cmd: 'separate', id, pcm: input, out })}\n`);
      });
      const place = join(this.cache, id);
      rmSync(place, { recursive: true, force: true });
      mkdirSync(place, { recursive: true });
      for (const file of ['unfinished', ...readdirSync(out)]) copyFileSync(join(out, file), join(place, file));
      rmSync(join(place, 'unfinished'), { force: true });
      this.trim(id);
    } finally {
      rmSync(out, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      rmSync(input, { force: true, maxRetries: 5, retryDelay: 100 });
      // Give the graphics memory back when nothing more comes.
      this.idle = setTimeout(() => this.stop(), IDLE_MS);
    }
  }

  storeRough(id: string, parts: Record<StemName, Uint8Array>): void {
    if (!/^[\w-]+$/.test(id)) return;
    const out = join(this.cache, id);
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'rough'), '');
    for (const stem of STEMS) writeFileSync(join(out, `${stem}.wav`), parts[stem]);
    this.trim(id);
  }

  pause(on: boolean): void { this.child?.stdin.write(`${JSON.stringify({ cmd: 'pause', on })}\n`); }

  cancel(): void {
    this.current?.fail(new Error('Cancelled.'));
    this.current = null;
    this.stop();
  }

  stop(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const child = this.child;
    this.child = null;
    this.started = null;
    child?.kill();
  }

  clear(): void {
    this.cancel();
    rmSync(this.cache, { recursive: true, force: true });
    mkdirSync(this.cache, { recursive: true });
  }
}
