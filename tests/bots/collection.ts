import type { Track } from '@/shared/types';
import { practiceTracks } from '../unit/bench';

/** A song as it comes from his disk: its own tempo, its own loudness, and a first beat somewhere behind the start. */
export const song = (n: number, bpm: number, loudness: number, seconds: number, change: Partial<Track> = {}): Track => ({
  ...practiceTracks()[0]!, id: `own-${n}`, source: `C:\\Music\\song ${n}.mp3`, title: `Song ${n}`, artist: `Singer ${n % 5}`, genre: ['Bollywood', 'Marathi', '', 'House'][n % 4]!, duration: seconds, gridChecked: false,
  analysis: { grid: { bpm, beatsPerBar: 4, anchors: [{ beat: 0, time: 0.11 + (n * 0.37) % 2.3 }] }, drifts: false, key: `${1 + (n * 5) % 12}${n % 2 ? 'A' : 'B'}`, loudness, lufs: loudness, peak: 0.99 }, ...change,
});
/** Loud and quiet ones, slow and fast ones, as a real collection has them. */
export const COLLECTION = [92, 94, 95.5, 97, 100, 104.2, 105, 108, 110.5, 118, 120.02, 122, 124, 125.4, 128, 128, 130, 140].map((bpm, i) => song(i, bpm, -8 - (i * 7) % 9, 190 + (i * 37) % 130));
