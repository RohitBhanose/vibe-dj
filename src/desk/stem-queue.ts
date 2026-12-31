import { DECKS } from '@/shared/types';
import type { Desk } from './desk';
import type { Library } from './library';
import { said, type Loader } from './loader';

export interface StemJob { id: string; title: string; state: 'waiting' | 'working' | 'failed'; progress: number; note: string }

/** Songs waiting for their stems, one at a time, and never while the crowd is listening to a gig. */
export class StemQueue {
  jobs: StemJob[] = [];
  paused = false;
  version = 0;
  private readonly listeners = new Set<() => void>();
  private busy = false;
  /** Songs whose parts somebody is waiting for at a deck. */
  private readonly asked = new Set<string>();

  constructor(private readonly library: Library, private readonly loader: Loader, private readonly desk: Desk, private readonly bridge: { cancel(): Promise<void>; pause(on: boolean): Promise<void> }) {}

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private changed(): void { this.version++; for (const l of this.listeners) l(); }

  has(id: string): boolean { return this.jobs.some((j) => j.id === id && j.state !== 'failed'); }

  /** It has no stems yet, or only a rough split although the separator is there by now. */
  lacks(id: string): boolean {
    const { ready, engine } = this.loader.stems;
    return ready[id] === undefined || (ready[id] === 'rough' && engine.kind !== 'rough');
  }

  add(ids: string[]): number {
    const fresh = [...new Set(ids)].flatMap((id) => {
      const track = this.library.get(id);
      return track && !track.source.startsWith('practice:') && this.lacks(id) && !this.has(id) ? [track] : [];
    });
    this.jobs = [...this.jobs.filter((j) => !fresh.some((t) => t.id === j.id)), ...fresh.map((t): StemJob => ({ id: t.id, title: t.title, state: 'waiting', progress: 0, note: '' }))];
    this.changed();
    void this.work();
    return fresh.length;
  }

  /** Somebody pressed Acapella or Instrumental on a song in one piece. Says what happens now. */
  ask(id: string): string {
    const title = this.library.get(id)?.title ?? 'This song';
    const already = this.has(id);
    this.asked.add(id);
    // Its stems are on disk, so they only have to join.
    if (!this.lacks(id)) { this.asked.delete(id); for (const deck of DECKS) if (this.desk.engine.decks[deck].track?.id === id) void this.desk.refresh(deck); return `The parts of ${title} are ready and join now. Press again in a moment.`; }
    if (!already) this.add([id]);
    if (this.paused) return `${title} is still in one piece. It is taken apart once the gig is over.`;
    return already ? `${title} is still being taken apart. You will be told when it is ready.` : `Taking ${title} apart first. It plays on, and you will be told when it is ready.`;
  }

  cancel(id: string): void {
    const job = this.jobs.find((j) => j.id === id);
    this.jobs = this.jobs.filter((j) => j.id !== id);
    if (job?.state === 'working') void this.bridge.cancel();
    this.changed();
  }

  cancelAll(): void {
    const working = this.jobs.some((j) => j.state === 'working');
    this.jobs = [];
    if (working) void this.bridge.cancel();
    this.changed();
  }

  setPaused(on: boolean): void {
    if (on === this.paused) return;
    this.paused = on;
    void this.bridge.pause(on);
    this.changed();
    if (!on) void this.work();
  }

  private async work(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    for (;;) {
      const job = this.paused ? undefined : this.jobs.find((j) => j.state === 'waiting');
      const track = job && this.library.get(job.id);
      if (!job) break;
      if (!track) { this.jobs = this.jobs.filter((j) => j !== job); continue; }
      job.state = 'working';
      this.changed();
      try {
        await this.loader.makeStems(track, (progress, note) => { job.progress = progress; if (note) job.note = note; this.changed(); });
        this.jobs = this.jobs.filter((j) => j !== job);
      } catch (error) {
        if (this.jobs.includes(job)) { job.state = 'failed'; job.note = said(error); }
      }
      for (const deck of DECKS) {
        if (this.desk.engine.decks[deck].track?.id !== track.id) continue;
        const joined = await this.desk.refresh(deck);
        if (joined && this.asked.delete(track.id)) this.desk.tell(`${track.title} is in parts now. Acapella and Instrumental work.`, 'good');
      }
      this.changed();
    }
    this.busy = false;
  }
}
