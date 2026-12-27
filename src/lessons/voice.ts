import { beatAt, timeAt } from '@/shared/music';
import type { Grid, Samples } from '@/shared/types';

/** Where somebody sings, measured in the vocal stem. One number for each beat from beat 0: the part of it with a voice. */
export type Voice = number[];

const FRAME = 0.04;
/** The loud parts of a vocal stem reach this, about 34 dB under full. Below it there is only what leaks in from the band. */
const PRESENT = 0.02;
/** A voice is at most this much weaker than its own loud parts, about 15 dB. What leaks in is weaker still. */
const NEAR = 0.18;
/** This part of a beat with a voice makes it a sung beat. */
const SUNG = 0.25;
/** Somebody sings right through this beat. */
const SOLID = 0.6;
/** A breath or a gap between two words, in beats. */
const BREATH = 2;

export function hearVoice(channels: Samples[], sampleRate: number, grid: Grid): Voice {
  const length = channels[0]?.length ?? 0;
  const size = Math.round(FRAME * sampleRate);
  const scale = channels[0] instanceof Int16Array ? 1 / 32768 : 1;
  const levels = new Float64Array(Math.floor(length / size));
  for (let f = 0; f < levels.length; f++) {
    let sum = 0, count = 0;
    // Every second sample tells the loudness as well, in half the time.
    for (const data of channels) for (let i = f * size; i < (f + 1) * size; i += 2) { sum += data[i]! * data[i]!; count++; }
    levels[f] = Math.sqrt(sum / count) * scale;
  }
  const loud = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.98)] ?? 0;
  const gate = loud < PRESENT ? Infinity : loud * NEAR;
  const beats = Math.max(0, Math.floor(beatAt(grid, length / sampleRate)));
  return Array.from({ length: beats }, (_, beat) => {
    const from = Math.max(0, Math.floor(timeAt(grid, beat) / FRAME));
    const to = Math.min(levels.length, Math.ceil(timeAt(grid, beat + 1) / FRAME));
    let heard = 0;
    for (let f = from; f < to; f++) if (levels[f]! > gate) heard++;
    return to > from ? heard / (to - from) : 0;
  });
}

/** Which beats are sung. A short rest between two sung beats belongs to the singing. */
export function sungBeats(voice: Voice): boolean[] {
  const sung = voice.map((share) => share >= SUNG);
  let last = -Infinity;
  for (let i = 0; i < sung.length; i++) {
    if (!sung[i]) continue;
    if (i - last - 1 <= BREATH) sung.fill(true, Math.max(0, last + 1), i);
    last = i;
  }
  return sung;
}

/** Whether somebody sings between these two beats of the song. */
export function singsBetween(voice: Voice, from: number, to: number): boolean {
  const first = Math.round(from);
  return sungBeats(voice).slice(Math.max(0, first), Math.max(first + 1, Math.round(to))).some(Boolean);
}

/** The first phrase from which somebody sings for `beats` beats: most of them, with never more than a bar of rest. */
export function sungStretch(voice: Voice, beats = 32, phrase = 32): number | null {
  const sung = sungBeats(voice);
  // The last phrase stays free, because a song that reaches it jumps back.
  for (let from = 0; from + beats <= sung.length - phrase; from += phrase) {
    let count = 0, rest = 0, longest = 0;
    for (let i = from; i < from + beats; i++) {
      if (sung[i]) { count++; rest = 0; } else longest = Math.max(longest, ++rest);
    }
    if (count >= beats * 0.6 && longest <= 4) return from;
  }
  return null;
}

/** The first place where the voice enters after a bar without it, or with the song, and sings right through two beats. */
export function voiceEntry(voice: Voice): number | null {
  const sung = sungBeats(voice);
  for (let i = 0; i < sung.length - 8; i++) {
    if (!sung[i] || sung.slice(Math.max(0, i - 4), i).some(Boolean)) continue;
    // It may come in late in its first beat.
    for (const b of [i, i + 1]) if (voice[b]! >= SOLID && voice[b + 1]! >= SOLID) return b;
  }
  return null;
}

/** The first stretch of at least `beats` beats without a voice that starts at a multiple of `align`, at or after `from`. */
export function quietStretch(voice: Voice, beats: number, from = 0, align = 4): number | null {
  const sung = sungBeats(voice);
  for (let at = Math.ceil(from / align) * align; at + beats <= sung.length; at += align) {
    if (!sung.slice(at, at + beats).some(Boolean)) return at;
  }
  return null;
}

/** A place where somebody sings, and a phrase before or after it `beats` beats without a voice, for a loop. */
export function introPlace(voice: Voice, beats = 8, jump = 32): { from: number; gap: number } | null {
  const sung = sungBeats(voice);
  for (const align of [8, 4]) {
    for (let gap = quietStretch(voice, beats, 0, align); gap !== null; gap = quietStretch(voice, beats, gap + align, align)) {
      for (const from of [gap - jump, gap + jump]) if (from >= 0 && sung[from] && sung[from + 1]) return { from, gap };
    }
  }
  return null;
}
