import { describe, expect, test } from 'vitest';
import { analyse, mixdown } from '@/analysis';
import { findTempo } from '@/analysis/tempo';
import { compose } from '@/pack/compose';
import { songBySlug } from '@/pack/songs-lookup';
import type { Song } from '@/pack/songs';
import { beatAt, bpmAt, mod, partAt, timeAt } from '@/shared/music';
import type { Grid } from '@/shared/types';

/** What songs from the charts do and a clean groove does not: cuts, other tempos, half-time snares, silence and noise. */
const SR = 44100;
const mono = (song: Song | string): { data: Float32Array; grid: Grid } => {
  const piece = compose(typeof song === 'string' ? songBySlug(song)! : song);
  const { left, right } = mixdown(piece.audio);
  return { data: left.map((v, i) => (v + right[i]!) / 2), grid: piece.grid };
};
/** The furthest any beat of `found` between two times lies from a beat of the truth, in ms, and whether each bar starts on a bar. */
function compare(found: Grid, truth: (time: number) => number, bpm: number, from: number, to: number): { ms: number; bars: boolean } {
  let ms = 0, bars = true;
  for (let b = Math.ceil(beatAt(found, from)); timeAt(found, b) < to; b++) {
    const beat = truth(timeAt(found, b));
    ms = Math.max(ms, (Math.abs(beat - Math.round(beat)) * 60000) / bpm);
    if (mod(b, 4) !== mod(Math.round(beat), 4)) bars = false;
  }
  return { ms, bars };
}
let seed = 7;
const random = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

describe('real songs', () => {
  test.each(['night-bus-home', 'glass-garden'])('%s with 0.31 s cut out of the middle: the beat is right on both sides', (slug) => {
    const { data, grid } = mono(slug);
    const at = Math.round(80.4 * SR), gone = Math.round(0.31 * SR);
    const cut = new Float32Array(data.length - gone);
    cut.set(data.subarray(0, at)); cut.set(data.subarray(at + gone), at);
    const r = findTempo(cut, SR);
    expect(r.drifts).toBe(false);
    expect(r.grid.anchors.filter((a) => a.cut)).toHaveLength(1);
    expect(compare(r.grid, (t) => beatAt(grid, t), grid.bpm, 10, 77)).toMatchObject({ bars: true });
    expect(compare(r.grid, (t) => beatAt(grid, t), grid.bpm, 10, 77).ms).toBeLessThan(10);
    const after = compare(r.grid, (t) => beatAt(grid, t + 0.31), grid.bpm, 84, 150);
    expect(after.ms).toBeLessThan(10);
    expect(after.bars).toBe(true);
  });

  test('a song that turns into another beat halfway gets both tempos', () => {
    const [a, b] = [mono('monsoon-letters'), mono('last-local')];
    const half = Math.round(75 * SR);
    const both = new Float32Array(half * 2);
    both.set(a.data.subarray(half, half * 2)); both.set(b.data.subarray(half, half * 2), half);
    const { grid } = findTempo(both, SR);
    expect(bpmAt(grid, 40)).toBeCloseTo(a.grid.bpm, 1);
    expect(bpmAt(grid, 110)).toBeCloseTo(b.grid.bpm, 1);
    expect([partAt(grid, 60), partAt(grid, 90)]).toEqual([0, 1]);
    expect(compare(grid, (t) => beatAt(a.grid, t + 75), a.grid.bpm, 5, 68).ms).toBeLessThan(10);
    expect(compare(grid, (t) => beatAt(b.grid, t), b.grid.bpm, 82, 145).ms).toBeLessThan(10);
  });

  /** Trap: one snare in the bar, on 3, and hats that run in triplets against the beat. */
  const trap = (hats: string): Song => {
    const base = songBySlug('chai-and-chrome')!;
    const groove = { softkick: ['X.....x...x.....', 'X..x..........x.'], clap: ['........X.......'], snare: ['........X.......'], hat: [hats] };
    return { ...base, bpm: 140, seed: 900, kit: { ...base.kit, swing: 0, start: { ...groove }, groove, lift: { openhat: ['......x.......x.'] }, fill: { ...groove, tom: ['..........x.x.x.'] } } };
  };
  test.each([['straight hats', 'x.x.x.x.x.x.x.x.'], ['hats three against four', 'x..x..x..x..x..x']])('a half-time snare with %s: 140, and the snare is beat 3', (_name, hats) => {
    const { data, grid } = mono(trap(hats));
    const r = findTempo(data, SR);
    expect(r.grid.bpm).toBe(140);
    const { ms, bars } = compare(r.grid, (t) => beatAt(grid, t), 140, 20, 120);
    expect(ms).toBeLessThan(10);
    expect(bars).toBe(true);
  });

  test('two minutes of silence after the song change nothing', () => {
    const { data } = mono('chai-and-chrome');
    const long = new Float32Array(data.length + 120 * SR);
    long.set(data);
    const [a, b] = [findTempo(data, SR).grid, findTempo(long, SR).grid];
    expect(b.bpm).toBe(a.bpm);
    expect(b.anchors).toHaveLength(1);
    expect(Math.abs(b.anchors[0]!.time - a.anchors[0]!.time)).toBeLessThan(0.001);
  });
});

describe('tapping along helps the search', () => {
  const { data, grid } = mono('lift-the-lights');
  const near = (beat: number, factor: number, off = 0) => ({ bpm: grid.bpm * factor * 1.02, time: timeAt(grid, beat) + off });
  test('taps that are a little too fast and late still lead to the exact beat', () => {
    const r = findTempo(data, SR, 4, near(100, 1, 0.05));
    expect(r.grid.bpm).toBe(grid.bpm);
    expect(compare(r.grid, (t) => beatAt(grid, t), grid.bpm, 10, 120).ms).toBeLessThan(10);
  });
  test('who counts in half time gets half time', () => {
    const r = findTempo(data, SR, 4, near(100, 0.5));
    expect(r.grid.bpm).toBeCloseTo(grid.bpm / 2, 1);
    expect(mod(Math.round(beatAt(grid, timeAt(r.grid, 40))), 2)).toBe(0);
  });
  test('who taps between the beats gets the beat there', () => {
    const r = findTempo(data, SR, 4, near(100, 1, 30 / grid.bpm));
    const beat = beatAt(grid, timeAt(r.grid, 40));
    expect(Math.abs(Math.abs(beat - Math.round(beat)) - 0.5)).toBeLessThan(0.05);
  });
});

describe('the app knows when it does not know', () => {
  const n = SR * 120;
  const sure = (data: Float32Array): boolean | undefined => analyse(data, data, SR).analysis.sure;
  test('a clear beat is trusted', () => { for (const slug of ['chai-and-chrome', 'lezim-lane', 'last-local']) expect(sure(mono(slug).data), slug).toBe(true); });
  test('noise, notes at random, something like speech and slow chords are not', () => {
    const notes = new Float32Array(n), speech = new Float32Array(n), pads = new Float32Array(n);
    for (let p = 0; p < n;) { p += Math.floor(SR * (0.15 + random() * 0.9)); const f = 200 + random() * 600, a = 0.1 + random() * 0.3; for (let i = 0; i < SR * 0.4 && p + i < n; i++) notes[p + i]! += a * Math.exp(-i / 6000) * Math.sin((2 * Math.PI * f * i) / SR); }
    for (let p = 0; p < n;) { p += Math.floor(SR * (0.12 + random() * 0.25 + (random() < 0.15 ? 0.6 : 0))); const l = SR * (0.08 + random() * 0.15); for (let i = 0; i < l && p + i < n; i++) speech[p + i]! += 0.3 * Math.sin((Math.PI * i) / l) * (random() - 0.5 + Math.sin((2 * Math.PI * 140 * i) / SR)); }
    for (let c = 0; c < 16; c++) for (const f of [220, 277, 330]) for (let i = 0; i < SR * 7.5; i++) pads[Math.floor(c * 7.5 * SR) + i]! += 0.1 * Math.sin((Math.PI * i) / SR / 7.5) * Math.sin((2 * Math.PI * f * (1 + (c % 4) / 12) * i) / SR);
    expect({ noise: sure(Float32Array.from({ length: n }, () => random() * 0.4 - 0.2)), notes: sure(notes), speech: sure(speech), pads: sure(pads) }).toEqual({ noise: false, notes: false, speech: false, pads: false });
  });
});
