import type { Near } from '@/analysis/tempo';
import type { WorkerAnswer, WorkerRequest } from '@/analysis/worker';
import type { Voice } from '@/lessons/voice';
import type { StemStatus, VibeBridge } from '@/shared/model';
import { STEMS, type Analysis, type AudioPart, type BeatsPerBar, type Grid, type Track, type TrackAudio, type Waveform } from '@/shared/types';

const SAMPLE_RATE = 44100;
/** The words of an error, without what the bridge puts in front of them. */
export const said = (error: unknown): string => (error instanceof Error ? error.message.replace(/^Error invoking remote method '\w+': (Error: )?/, '') : String(error));
type Request = WorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

/** A few workers, so that importing a folder uses the machine without taking it over. */
class Pool {
  private readonly idle: Worker[] = [];
  private made = 0;
  private readonly queue: { request: Request; transfer: Transferable[]; done: (a: WorkerAnswer) => void; fail: (e: Error) => void; progress?: (p: number) => void }[] = [];
  private next = 0;

  constructor(private readonly size: number) {}

  run<T extends Request['type']>(request: Extract<Request, { type: T }>, transfer: Transferable[] = [], progress?: (p: number) => void): Promise<Extract<WorkerAnswer, { type: T }>> {
    return new Promise((done, fail) => {
      this.queue.push({ request, transfer, done: done as (a: WorkerAnswer) => void, fail, ...(progress ? { progress } : {}) });
      this.pump();
    });
  }

  private pump(): void {
    if (this.queue.length === 0) return;
    let worker = this.idle.pop();
    if (!worker) {
      if (this.made >= this.size) return;
      this.made++;
      worker = new Worker(new URL('../analysis/worker.ts', import.meta.url), { type: 'module' });
    }
    const job = this.queue.shift()!;
    const free = worker;
    const finish = (): void => { free.onmessage = null; free.onerror = null; this.idle.push(free); this.pump(); };
    free.onmessage = (event: MessageEvent<WorkerAnswer>) => {
      const a = event.data;
      if (a.type === 'progress') { job.progress?.(a.progress); return; }
      finish();
      if (a.type === 'error') job.fail(new Error(a.message)); else job.done(a);
    };
    free.onerror = (event) => { finish(); job.fail(new Error(event.message)); };
    free.postMessage({ ...job.request, id: ++this.next }, job.transfer);
  }
}

export interface Loaded { audio: TrackAudio; analysis: Analysis | null; waveform: Waveform | null }

/** The memory behind these channels, handed over instead of copied. One channel may stand for both sides. */
const handOver = (channels: Float32Array[]): Transferable[] => [...new Set(channels.map((c) => c.buffer as ArrayBuffer))];

/** Turns a track of the library into sound for a deck. Keeps nothing: decoded audio is large, so only the decks hold it. */
export class Loader {
  private readonly pool = new Pool(Math.max(2, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 3))));
  /** For the song a deck is waiting for, so that it never queues behind a folder that is being imported. */
  private readonly quick = new Pool(4);
  private readonly decoder = new OfflineAudioContext(2, 1, SAMPLE_RATE);
  stems: StemStatus = { engine: { kind: 'rough', reason: '' }, cacheBytes: 0, ready: {} };
  /** Where somebody sings, in the songs that were last loaded with stems of the separator. */
  readonly voices = new Map<string, Voice>();

  constructor(private readonly bridge: VibeBridge) {}

  async refreshStems(): Promise<StemStatus> { this.stems = await this.bridge.call('stemStatus'); return this.stems; }

  async practice(slug: string, analyse: boolean): Promise<Loaded> {
    const { audio, analysis, waveform } = await (analyse ? this.pool : this.quick).run({ type: 'practice', slug, analyse });
    return { audio, analysis, waveform };
  }

  /** Only ever something of this app, which the type makes sure of. */
  private async read(path: `/${string}`): Promise<ArrayBuffer> {
    const response = await fetch(path);
    if (!response.ok) throw new Error('missing');
    return response.arrayBuffer();
  }

  /** The song itself, as two channels. Throws with a sentence for the player. */
  async song(track: Track): Promise<{ left: Float32Array; right: Float32Array }> {
    let buffer: AudioBuffer;
    try {
      buffer = await this.decoder.decodeAudioData(await this.read(`/media/${encodeURIComponent(track.id)}`));
    } catch (error) {
      const missing = error instanceof Error && error.message === 'missing';
      throw new Error(missing
        ? `${track.title} is not where it was. On the Full desk, click it and press "Find file" to show where it moved.`
        : `${track.title} could not be read. The file is damaged or not really music. Copy it again from where you got it.`, { cause: error });
    }
    const left = buffer.getChannelData(0);
    return { left, right: buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left };
  }

  async load(track: Track): Promise<Loaded> {
    if (track.source.startsWith('practice:')) return this.practice(track.source.slice(9), track.analysis === null);
    const quality = this.stems.ready[track.id];
    this.voices.delete(track.id);
    if (quality) {
      try {
        const { parts, voice } = await this.cachedStems(track.id, quality === 'rough' ? null : track.analysis?.grid ?? null);
        if (voice) this.voices.set(track.id, voice);
        return { audio: { sampleRate: SAMPLE_RATE, length: parts[0]!.channels[0]!.length, parts, stemQuality: quality }, analysis: null, waveform: null };
      } catch { /* the cache was cleared meanwhile, so play the song itself */ }
    }
    const { left, right } = await this.song(track);
    return {
      audio: { sampleRate: SAMPLE_RATE, length: left.length, stemQuality: null, parts: [{ stem: 'mix', channels: left === right ? [left] : [left, right] }] },
      analysis: null, waveform: null,
    };
  }

  /** The stems on disk. Turning them into what a deck plays takes most of a second, so workers do it and the desk stays quick. */
  private async cachedStems(id: string, grid: Grid | null): Promise<{ parts: AudioPart[]; voice: Voice | null }> {
    const files = STEMS.map((stem) => this.read(`/stem/${encodeURIComponent(id)}/${stem}`));
    let turn: Promise<unknown> = Promise.all(files);
    const all = await Promise.all(STEMS.map(async (stem, i) => {
      // The browser copies every decoded sound on the thread that draws the desk. One at a time, the desk moves in between.
      const decoded = turn.then(async () => this.decoder.decodeAudioData(await files[i]!));
      turn = decoded;
      const buffer = await decoded;
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
      // The drills want to know where the voice is.
      const done = await this.quick.run({ type: 'stem', channels, sampleRate: SAMPLE_RATE, grid: stem === 'vocal' ? grid : null }, handOver(channels));
      return { part: { stem, channels: done.channels } satisfies AudioPart, voice: done.voice };
    }));
    return { parts: all.map((x) => x.part), voice: all.find((x) => x.voice)?.voice ?? null };
  }

  async analyse(track: Track, beatsPerBar: BeatsPerBar = 4, near?: Near): Promise<{ analysis: Analysis; waveform: Waveform; duration: number }> {
    if (track.source.startsWith('practice:')) {
      const { audio, analysis, waveform } = await this.practice(track.source.slice(9), true);
      return { analysis: analysis!, waveform: waveform!, duration: audio.length / SAMPLE_RATE };
    }
    const { left, right } = await this.song(track);
    const duration = left.length / SAMPLE_RATE;
    if (duration < 1) throw new Error(`${track.title} is shorter than a second, so there is nothing to mix.`);
    const { analysis, waveform } = await this.pool.run({ type: 'analyse', left, right, sampleRate: SAMPLE_RATE, beatsPerBar, near }, handOver([left, right]));
    return { analysis, waveform, duration };
  }

  /** Make stems with the real separator, or roughly when it is not there. */
  async makeStems(track: Track, progress: (p: number, note: string) => void): Promise<void> {
    let failed = '';
    if (this.stems.engine.kind !== 'rough') {
      const { left, right } = await this.song(track);
      const { pcm } = await this.quick.run({ type: 'pack', left, right }, handOver([left, right]));
      const off = this.bridge.onStems((p) => { if (p.trackId === track.id) progress(p.progress, p.note); });
      try {
        await this.bridge.call('separate', track.id, pcm);
        await this.refreshStems();
        return;
      } catch (error) {
        if (String(error).includes('Cancelled')) throw error;
        failed = said(error);
        progress(0, 'The separator did not work for this song, so it gets a rough split.');
      } finally { off(); }
    }
    const { left, right } = await this.song(track);
    const { files } = await this.pool.run({ type: 'split', left, right, sampleRate: SAMPLE_RATE }, handOver([left, right]), (p) => progress(p, ''));
    await this.bridge.call('storeRoughStems', track.id, files);
    await this.refreshStems();
    if (failed) throw new Error(`The separator did not work for it, so it has a rough split. ${failed}`);
  }
}
