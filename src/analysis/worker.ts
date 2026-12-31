/// <reference lib="webworker" />
import { compose } from '@/pack/compose';
import { songBySlug } from '@/pack/songs-lookup';
import type { Analysis, AudioPart, BeatsPerBar, TrackAudio, Waveform } from '@/shared/types';
import { analyse, mixdown } from './index';
import { roughSplit } from './rough-stems';
import type { Near } from './tempo';

export type WorkerRequest =
  | { id: number; type: 'practice'; slug: string; analyse: boolean }
  | { id: number; type: 'analyse'; left: Float32Array; right: Float32Array; sampleRate: number; beatsPerBar: BeatsPerBar; near?: Near | undefined }
  | { id: number; type: 'split'; left: Float32Array; right: Float32Array; sampleRate: number };

export type WorkerAnswer =
  | { id: number; type: 'practice'; audio: TrackAudio; analysis: Analysis | null; waveform: Waveform | null }
  | { id: number; type: 'analyse'; analysis: Analysis; waveform: Waveform }
  | { id: number; type: 'split'; parts: AudioPart[] }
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
    } else {
      const parts = roughSplit(request.left, request.right, request.sampleRate, (progress) => answer({ id: request.id, type: 'progress', progress }));
      answer({ id: request.id, type: 'split', parts }, buffersOf(parts));
    }
  } catch (error) {
    answer({ id: request.id, type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
