/// <reference lib="webworker" />
import { compose } from '@/pack/compose';
import { songBySlug } from '@/pack/songs-lookup';
import { hearVoice, type Voice } from '@/lessons/voice';
import type { Analysis, AudioPart, BeatsPerBar, Grid, StemName, TrackAudio, Waveform } from '@/shared/types';
import { analyse, mixdown } from './index';
import { interleave, toInt16, wavFile } from './pcm';
import { roughSplit } from './rough-stems';
import type { Near } from './tempo';

export type WorkerRequest =
  | { id: number; type: 'practice'; slug: string; analyse: boolean }
  | { id: number; type: 'analyse'; left: Float32Array; right: Float32Array; sampleRate: number; beatsPerBar: BeatsPerBar; near?: Near | undefined }
  /** One stem as it was decoded. With a grid it also hears where somebody sings. */
  | { id: number; type: 'stem'; channels: Float32Array[]; sampleRate: number; grid: Grid | null }
  /** The song the way the separator reads it. */
  | { id: number; type: 'pack'; left: Float32Array; right: Float32Array }
  | { id: number; type: 'split'; left: Float32Array; right: Float32Array; sampleRate: number };

export type WorkerAnswer =
  | { id: number; type: 'practice'; audio: TrackAudio; analysis: Analysis | null; waveform: Waveform | null }
  | { id: number; type: 'analyse'; analysis: Analysis; waveform: Waveform }
  | { id: number; type: 'stem'; channels: Int16Array[]; voice: Voice | null }
  | { id: number; type: 'pack'; pcm: Uint8Array }
  | { id: number; type: 'split'; files: Record<StemName, Uint8Array> }
  | { id: number; type: 'progress'; progress: number }
  | { id: number; type: 'error'; message: string };

const buffersOf = (parts: AudioPart[]): Transferable[] => parts.flatMap((p) => p.channels.map((c) => c.buffer as ArrayBuffer));
const answer = (message: WorkerAnswer, transfer: Transferable[] = []): void => { postMessage(message, { transfer }); };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    if (request.type === 'practice') {
      const song = songBySlug(request.slug);
      if (!song) throw new Error(`There is no practice track called ${request.slug}.`);
      const { audio } = compose(song);
      let analysis: Analysis | null = null;
      let waveform: Waveform | null = null;
      if (request.analyse) {
        const { left, right } = mixdown(audio);
        ({ analysis, waveform } = analyse(left, right, audio.sampleRate, song.beatsPerBar));
      }
      answer({ id: request.id, type: 'practice', audio, analysis, waveform }, buffersOf(audio.parts));
    } else if (request.type === 'analyse') {
      answer({ id: request.id, type: 'analyse', ...analyse(request.left, request.right, request.sampleRate, request.beatsPerBar, request.near) });
    } else if (request.type === 'stem') {
      const channels = request.channels.map(toInt16);
      const voice = request.grid && hearVoice(channels, request.sampleRate, request.grid);
      answer({ id: request.id, type: 'stem', channels, voice }, channels.map((c) => c.buffer as ArrayBuffer));
    } else if (request.type === 'pack') {
      const pcm = new Uint8Array(interleave([toInt16(request.left), toInt16(request.right)]).buffer);
      answer({ id: request.id, type: 'pack', pcm }, [pcm.buffer as ArrayBuffer]);
    } else {
      const parts = roughSplit(request.left, request.right, request.sampleRate, (progress) => answer({ id: request.id, type: 'progress', progress }));
      const files = Object.fromEntries(parts.map((p) => [p.stem, wavFile(p.channels as Int16Array[], request.sampleRate)])) as Record<StemName, Uint8Array>;
      answer({ id: request.id, type: 'split', files }, Object.values(files).map((f) => f.buffer as ArrayBuffer));
    }
  } catch (error) {
    answer({ id: request.id, type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
