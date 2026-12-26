import type { Analysis, BeatsPerBar, TrackAudio, Waveform } from '@/shared/types';
import { findKey } from './key';
import { loudness, lufs } from './loudness';
import { findTempo } from './tempo';
import { waveform } from './waveform';

/** All parts of a track added together. */
export function mixdown(audio: TrackAudio): { left: Float32Array; right: Float32Array } {
  const left = new Float32Array(audio.length);
  const right = new Float32Array(audio.length);
  for (const part of audio.parts) {
    const [a, b = a] = part.channels;
    if (!a || !b) continue;
    const scale = a instanceof Int16Array ? 1 / 32767 : 1;
    for (let i = 0; i < audio.length; i++) { left[i]! += a[i]! * scale; right[i]! += b[i]! * scale; }
  }
  return { left, right };
}

export function analyse(left: Float32Array, right: Float32Array, sampleRate: number, beatsPerBar: BeatsPerBar = 4): { analysis: Analysis; waveform: Waveform } {
  const mono = new Float32Array(left.length);
  let peak = 0;
  for (let i = 0; i < mono.length; i++) {
    mono[i] = (left[i]! + right[i]!) / 2;
    peak = Math.max(peak, Math.abs(left[i]!), Math.abs(right[i]!));
  }
  const { grid, drifts } = findTempo(mono, sampleRate, beatsPerBar);
  return {
    analysis: { grid, drifts, key: findKey(mono, sampleRate), loudness: loudness(left, right, sampleRate), lufs: lufs(left, right, sampleRate), peak },
    waveform: waveform(mono, sampleRate),
  };
}
