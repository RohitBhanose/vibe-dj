import type { AudioGraph } from '@/audio/graph';
import type { Recording, Timeline, VibeBridge } from '@/shared/model';

/** Writes what leaves the desk to disk while it plays, so that a long set never sits in memory. */
export class Recorder {
  id: string | null = null;
  /** Audio time of the first recorded sample. Null until the first sound. */
  startedAt: number | null = null;
  private pending: Int16Array[] = [];
  private size = 0;
  private writing: Promise<void> = Promise.resolve();
  private stopped: (() => void) | null = null;

  constructor(private readonly bridge: VibeBridge, private readonly graph: AudioGraph) {}

  get running(): boolean { return this.id !== null; }

  async start(name: string, gig: string | null): Promise<void> {
    if (this.id) return;
    this.id = await this.bridge.call('startRecording', name, gig);
    this.startedAt = null;
    this.graph.startRecording({
      onStart: (time) => { this.startedAt = time; },
      onPcm: (pcm) => { this.pending.push(pcm); this.size += pcm.length; if (this.size > 88200) this.write(); },
      onStop: () => { this.stopped?.(); },
    });
  }

  private write(): void {
    const { id } = this;
    if (!id || this.size === 0) return;
    const all = new Int16Array(this.size);
    let at = 0;
    for (const part of this.pending) { all.set(part, at); at += part.length; }
    this.pending = [];
    this.size = 0;
    this.writing = this.writing.then(() => this.bridge.call('appendRecording', id, new Uint8Array(all.buffer)));
  }

  async stop(timeline: Timeline): Promise<Recording | null> {
    const { id } = this;
    if (!id) return null;
    await new Promise<void>((done) => { this.stopped = done; this.graph.stopRecording(); });
    this.stopped = null;
    this.write();
    await this.writing;
    this.id = null;
    return this.bridge.call('finishRecording', id, timeline);
  }

  /** Stop and forget. */
  async discard(): Promise<void> {
    const saved = await this.stop({ spans: [], moments: [], transitions: [], barSeconds: 2 });
    if (saved) await this.bridge.call('deleteRecording', saved.id);
  }
}
