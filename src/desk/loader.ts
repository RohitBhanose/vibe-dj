import type { Near } from '@/analysis/tempo';
import type { WorkerAnswer, WorkerRequest } from '@/analysis/worker';
import { hearVoice, type Voice } from '@/lessons/voice';
import type { StemStatus, VibeBridge } from '@/shared/model';
import { STEMS, type Analysis, type AudioPart, type BeatsPerBar, type StemName, type Track, type TrackAudio, type Waveform } from '@/shared/types';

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

const toInt16 = (data: Float32Array): Int16Array => {
  const out = new Int16Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(data[i]! * 32767)));
  return out;
};

function wavFile(channels: Int16Array[]): Uint8Array {
  const frames = channels[0]!.length;
  const count = channels.length;
  const bytes = new Uint8Array(44 + frames * count * 2);
  const v = new DataView(bytes.buffer);
  const text = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); v.setUint32(4, bytes.length - 8, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, count, true); v.setUint32(24, SAMPLE_RATE, true); v.setUint32(28, SAMPLE_RATE * count * 2, true); v.setUint16(32, count * 2, true);
  v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, frames * count * 2, true);
  const pcm = new Int16Array(bytes.buffer, 44);
  for (let i = 0; i < frames; i++) for (let c = 0; c < count; c++) pcm[i * count + c] = channels[c]![i]!;
  return bytes;
}

/** Turns a track of the library into sound for a deck. Keeps nothing: decoded audio is large, so only the decks hold it. */
export class Loader {
  private readonly pool = new Pool(Math.max(2, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 3))));
  private readonly decoder = new OfflineAudioContext(2, 1, SAMPLE_RATE);
  stems: StemStatus = { engine: { kind: 'rough', reason: '' }, cacheBytes: 0, ready: {} };
  /** Where somebody sings, in the songs that were last loaded with stems of the separator. */
  readonly voices = new Map<string, Voice>();

  constructor(private readonly bridge: VibeBridge) {}

  async refreshStems(): Promise<StemStatus> { this.stems = await this.bridge.call('stemStatus'); return this.stems; }

  async practice(slug: string, analyse: boolean): Promise<Loaded> {
    const { audio, analysis, waveform } = await this.pool.run({ type: 'practice', slug, analyse });
    return { audio, analysis, waveform };
  }

  /** Only ever something of this app, which the type makes sure of. */
  private async decode(path: `/${string}`): Promise<AudioBuffer> {
    const response = await fetch(path);
    if (!response.ok) throw new Error('missing');
    return this.decoder.decodeAudioData(await response.arrayBuffer());
  }

  /** The song itself, as two channels. Throws with a sentence for the player. */
  async song(track: Track): Promise<{ left: Float32Array; right: Float32Array }> {
    let buffer: AudioBuffer;
    try {
      buffer = await this.decode(`/media/${encodeURIComponent(track.id)}`);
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
        const parts = await this.cachedStems(track.id);
        // The drills want to know where the voice is. It takes a few ms while the stems are at hand.
        const vocal = parts.find((p) => p.stem === 'vocal');
        if (vocal && track.analysis && quality !== 'rough') this.voices.set(track.id, hearVoice(vocal.channels, SAMPLE_RATE, track.analysis.grid));
        return { audio: { sampleRate: SAMPLE_RATE, length: parts[0]!.channels[0]!.length, parts, stemQuality: quality }, analysis: null, waveform: null };
      } catch { /* the cache was cleared meanwhile, so play the song itself */ }
    }
    const { left, right } = await this.song(track);
    return {
      audio: { sampleRate: SAMPLE_RATE, length: left.length, stemQuality: null, parts: [{ stem: 'mix', channels: left === right ? [left] : [left, right] }] },
      analysis: null, waveform: null,
    };
  }

  private async cachedStems(id: string): Promise<AudioPart[]> {
    return Promise.all(STEMS.map(async (stem): Promise<AudioPart> => {
      const buffer = await this.decode(`/stem/${encodeURIComponent(id)}/${stem}`);
      return { stem, channels: Array.from({ length: buffer.numberOfChannels }, (_, c) => toInt16(buffer.getChannelData(c))) };
    }));
  }

  async analyse(track: Track, beatsPerBar: BeatsPerBar = 4, near?: Near): Promise<{ analysis: Analysis; waveform: Waveform; duration: number }> {
    if (track.source.startsWith('practice:')) {
      const { audio, analysis, waveform } = await this.practice(track.source.slice(9), true);
      return { analysis: analysis!, waveform: waveform!, duration: audio.length / SAMPLE_RATE };
    }
    const { left, right } = await this.song(track);
    const duration = left.length / SAMPLE_RATE;
    if (duration < 1) throw new Error(`${track.title} is shorter than a second, so there is nothing to mix.`);
    const [a, b] = [left.slice(), right.slice()];
    const { analysis, waveform } = await this.pool.run({ type: 'analyse', left: a, right: b, sampleRate: SAMPLE_RATE, beatsPerBar, near }, [a.buffer, b.buffer]);
    return { analysis, waveform, duration };
  }

  /** Make stems with the real separator, or roughly when it is not there. */
  async makeStems(track: Track, progress: (p: number, note: string) => void): Promise<void> {
    let failed = '';
    const { left, right } = await this.song(track);
    if (this.stems.engine.kind !== 'rough') {
      const pcm = new Int16Array(left.length * 2);
      const [l, r] = [toInt16(left), toInt16(right)];
      for (let i = 0; i < l.length; i++) { pcm[i * 2] = l[i]!; pcm[i * 2 + 1] = r[i]!; }
      const off = this.bridge.onStems((p) => { if (p.trackId === track.id) progress(p.progress, p.note); });
      try {
        await this.bridge.call('separate', track.id, new Uint8Array(pcm.buffer));
        await this.refreshStems();
        return;
      } catch (error) {
        if (String(error).includes('Cancelled')) throw error;
        failed = said(error);
        progress(0, 'The separator did not work for this song, so it gets a rough split.');
      } finally { off(); }
    }
    const [a, b] = [left.slice(), right.slice()];
    const { parts } = await this.pool.run({ type: 'split', left: a, right: b, sampleRate: SAMPLE_RATE }, [a.buffer, b.buffer], (p) => progress(p, ''));
    const files = Object.fromEntries(parts.map((p) => [p.stem, wavFile(p.channels as Int16Array[])])) as Record<StemName, Uint8Array>;
    await this.bridge.call('storeRoughStems', track.id, files);
    await this.refreshStems();
    if (failed) throw new Error(`The separator did not work for it, so it has a rough split. ${failed}`);
  }
}
