import type { BeatsPerBar, Grid, GridAnchor } from './types';

export const PHRASE_BARS = 8;

export const simpleGrid = (bpm: number, first: number, beatsPerBar: BeatsPerBar = 4): Grid =>
  ({ bpm, beatsPerBar, anchors: [{ beat: 0, time: first }] });

/** Fractional beat number at a track time in seconds. */
export function beatAt(grid: Grid, time: number): number {
  const a = grid.anchors;
  const first = a[0]!;
  if (time <= first.time || a.length === 1) return first.beat + ((time - first.time) * grid.bpm) / 60;
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1]!;
    const q = a[i]!;
    if (time < q.time) return p.beat + ((time - p.time) * (q.beat - p.beat)) / (q.time - p.time);
  }
  const last = a[a.length - 1]!;
  return last.beat + ((time - last.time) * grid.bpm) / 60;
}

/** Track time in seconds of a fractional beat number. */
export function timeAt(grid: Grid, beat: number): number {
  const a = grid.anchors;
  const first = a[0]!;
  if (beat <= first.beat || a.length === 1) return first.time + ((beat - first.beat) * 60) / grid.bpm;
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1]!;
    const q = a[i]!;
    if (beat < q.beat) return p.time + ((beat - p.beat) * (q.time - p.time)) / (q.beat - p.beat);
  }
  const last = a[a.length - 1]!;
  return last.time + ((beat - last.beat) * 60) / grid.bpm;
}

/** How many cuts of the song lie behind this time. The beat runs on evenly for as long as the number stays the same. */
export const partAt = (grid: Grid, time: number): number => grid.anchors.reduce((n, a) => n + (a.cut && a.time <= time ? 1 : 0), 0);

/** Tempo of the track itself at a time, before the tempo slider. */
export function bpmAt(grid: Grid, time: number): number {
  const a = grid.anchors;
  // Between the last beat before a cut and the first one after it no tempo can be measured, so the old one goes on.
  const next = a.findIndex((q) => time < q.time);
  if (next > 0 && a[next]!.cut) return next > 1 && !a[next - 1]!.cut ? bpmAt(grid, a[next - 1]!.time - 1e-6) : grid.bpm;
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1]!;
    const q = a[i]!;
    if (time >= p.time && time < q.time) return ((q.beat - p.beat) * 60) / (q.time - p.time);
  }
  return grid.bpm;
}

export const phraseBeats = (grid: Grid): number => grid.beatsPerBar * PHRASE_BARS;

/** Remainder that is never negative. */
export const mod = (value: number, size: number): number => ((value % size) + size) % size;

/** Wrap to the range -size/2 .. size/2. */
export const wrap = (value: number, size: number): number => {
  const m = mod(value, size);
  return m > size / 2 ? m - size : m;
};

export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** The multiple of `size` (for example a bar) nearest to `beat`. */
export const nearest = (beat: number, size: number): number => Math.round(beat / size) * size;

/** Speed for `own` that matches `target` BPM, allowing half or double time, whichever is closest to normal speed. */
export function matchRate(own: number, target: number): number {
  const options = [target / own, (target * 2) / own, target / (own * 2)];
  return options.reduce((best, r) => (Math.abs(Math.log(r)) < Math.abs(Math.log(best)) - 1e-9 ? r : best));
}

/** Tempo difference as a fraction, allowing half or double time. */
export const tempoGap = (a: number, b: number): number => Math.abs(matchRate(a, b) - 1);

export const scaleGrid = (grid: Grid, factor: number): Grid => ({
  ...grid,
  bpm: grid.bpm * factor,
  anchors: grid.anchors.map((a): GridAnchor => ({ ...a, beat: Math.round(a.beat * factor) })),
});

export const shiftGrid = (grid: Grid, seconds: number): Grid => ({
  ...grid,
  anchors: grid.anchors.map((a) => ({ ...a, time: a.time + seconds })),
});

/** Renumber so that the beat nearest `time` becomes beat 1 of a bar, and move it exactly there. */
export function setBarStart(grid: Grid, time: number): Grid {
  const nearestBeat = Math.round(beatAt(grid, time));
  const delta = time - timeAt(grid, nearestBeat);
  const offset = mod(nearestBeat, grid.beatsPerBar);
  return { ...grid, anchors: grid.anchors.map((a) => ({ ...a, beat: a.beat - offset, time: a.time + delta })) };
}

/** Count anew so that the beat nearest `time` is beat 1 of a bar. Every beat stays where it is, and so do the bars on the far side of a cut. */
export function countFrom(grid: Grid, time: number): Grid {
  const bar = grid.beatsPerBar;
  const offset = mod(Math.round(beatAt(grid, time)), bar);
  if (offset === 0) return grid;
  const part = partAt(grid, time);
  let n = 0;
  return { ...grid, anchors: grid.anchors.map((a) => {
    if (a.cut) n++;
    return { ...a, beat: a.beat + (n < part ? 0 : n > part ? (part === 0 ? 0 : bar) : part === 0 ? -offset : bar - offset) };
  }) };
}

/** Pin the beat nearest to `time` exactly there. The tempo before it bends to fit. */
export function addAnchor(grid: Grid, time: number): Grid {
  const beat = Math.round(beatAt(grid, time));
  const kept = grid.anchors.filter((a) => a.beat !== beat && Math.abs(a.time - time) > 0.25);
  const anchors = [...kept, { beat, time }].sort((a, b) => a.beat - b.beat);
  const ordered = anchors.every((a, i) => i === 0 || a.time > anchors[i - 1]!.time);
  return ordered ? { ...grid, anchors } : grid;
}

/** "1 second", "4 seconds". */
export const inSeconds = (seconds: number): string => { const n = Math.max(1, Math.round(seconds)); return `${n} second${n === 1 ? '' : 's'}`; };

export const formatTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
