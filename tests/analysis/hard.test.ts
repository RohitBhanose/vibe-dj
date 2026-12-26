import { describe, expect, test } from 'vitest';
import { analyse, mixdown } from '@/analysis';
import { findKey, keyName } from '@/analysis/key';
import { loudness, lufs } from '@/analysis/loudness';
import { findTempo } from '@/analysis/tempo';
import { compose } from '@/pack/compose';
import { songBySlug } from '@/pack/songs-lookup';
import { SONGS, type Song } from '@/pack/songs';
import { addAnchor, beatAt, mod, scaleGrid, setBarStart, shiftGrid, simpleGrid, timeAt } from '@/shared/music';

const SR = 44100;
const mono = (slug: string): { data: Float32Array; song: Song; first: number } => {
  const song = songBySlug(slug)!;
  const piece = compose(song);
  const { left, right } = mixdown(piece.audio);
  return { data: left.map((v, i) => (v + right[i]!) / 2), song, first: piece.grid.anchors[0]!.time };
};

/** Play a recording at a speed that changes over time, as a live drummer would. */
function warp(data: Float32Array, speed: (seconds: number) => number): Float32Array {
  const out: number[] = [];
  for (let p = 0, i = 0; p < data.length - 1; i++) {
    const k = Math.floor(p);
    out.push(data[k]! + (data[k + 1]! - data[k]!) * (p - k));
    p += speed(i / SR);
  }
  return Float32Array.from(out);
}

describe.each(['front-row-baraat', 'monsoon-letters', 'night-bus-home'])('B3 tempo that moves: %s', (slug) => {
  const { data, song } = mono(slug);
  test.each([
    ['speeds up and slows down by 1.5%', (t: number) => 1 + 0.015 * Math.sin((2 * Math.PI * t) / 70)],
    ['gains 2% from start to end', (t: number) => 1 + 0.00016 * t],
    ['wanders by only 0.4%', (t: number) => 1 + 0.004 * Math.sin((2 * Math.PI * t) / 50)],
  ])('a drummer who %s is flagged', (_name, speed) => {
    expect(findTempo(warp(data, speed), SR).drifts).toBe(true);
  });
  test('a steady tempo that is not a whole number is found and not flagged', () => {
    const r = findTempo(warp(data, () => 1.0137), SR);
    expect(Math.abs(r.grid.bpm - song.bpm * 1.0137)).toBeLessThan(0.05);
    expect(r.drifts).toBe(false);
  });
});

describe('B3 bars of 3, 6 and 7 beats', () => {
  /** A groove with a heavy first beat for any bar length, built from a normal song. */
  const inBars = (beats: 3 | 7): Song => {
    const base = songBySlug('river-swing')!;
    const bar = (text: string): string[] => [Array.from({ length: beats }, (_, b) => text[b] ?? '.').map((c) => `${c}...`).join('')];
    // Rupak: tin tin na, dhin na dhin na, with the weight on 1, 4 and 6.
    const low = beats === 7 ? 'X..x.x.' : 'X..';
    const high = beats === 7 ? 'oox.x.x' : '.xx';
    return {
      ...base, beatsPerBar: beats, bpm: 120, seed: 500 + beats,
      kit: { ...base.kit, start: { ge: bar(low), na: bar(high) }, groove: { ge: bar(low), na: bar(high), softkick: bar('X..') }, lift: { manjeera: bar('x.x') }, fill: { ge: bar(low), na: [bar('xxxxxxx')[0]!.replaceAll('.', 'o')] } },
      bass: { ...base.bass, line: bar('r..5.r.').map((l) => l.slice(0, beats * 4)) }, comp: { ...base.comp, rhythm: bar('x.x') },
      hook: { ...base.hook, rhythm: bar('xxx.x') }, vocalRhythm: bar('x.x.x'),
    };
  };
  test.each([3, 7] as const)('%i beats: the first beat of the bar is found', (beats) => {
    const song = inBars(beats);
    const piece = compose(song);
    const { left, right } = mixdown(piece.audio);
    const r = findTempo(left.map((v, i) => (v + right[i]!) / 2), SR, beats);
    expect(Math.abs(r.grid.bpm - 120)).toBeLessThan(0.05);
    const beat = beatAt(piece.grid, r.grid.anchors[0]!.time);
    expect(mod(Math.round(beat), beats)).toBe(0);
    expect(Math.abs(beat - Math.round(beat)) * 500).toBeLessThan(10);
  });
});

describe('B3 grid editor', () => {
  test('repairs a grid with half the tempo and beat 1 in the wrong place', () => {
    const truth = simpleGrid(120, 0.31);
    let broken = shiftGrid(simpleGrid(60, 0.31), 0.73);
    broken = scaleGrid(broken, 2);
    broken = setBarStart(broken, 0.31 + 0.5 * 16);
    expect(broken.bpm).toBe(120);
    const beat = beatAt(truth, timeAt(broken, 0));
    expect(Math.abs(beat - Math.round(beat))).toBeLessThan(1e-6);
    expect(mod(Math.round(beat), 4)).toBe(0);
  });
  test('anchors let the tempo change between them and leave the rest alone', () => {
    let grid = simpleGrid(120, 0);
    grid = addAnchor(grid, 16.1);
    expect(timeAt(grid, 32)).toBeCloseTo(16.1, 9);
    expect(timeAt(grid, 16)).toBeCloseTo(8.05, 9);
    expect(timeAt(grid, 34)).toBeCloseTo(17.1, 9);
    grid = addAnchor(grid, 24);
    expect(grid.anchors).toHaveLength(3);
    for (let b = -8; b < 80; b += 0.37) expect(beatAt(grid, timeAt(grid, b))).toBeCloseTo(b, 6);
  });
});

test('key: a plain cadence is recognised', () => {
  const chord = (notes: number[], at: number, out: Float32Array): void => {
    for (const n of notes) for (let i = 0; i < SR * 2; i++) out[at + i]! += 0.1 * Math.sin((2 * Math.PI * 440 * 2 ** ((n - 69) / 12) * i) / SR);
  };
  const major = new Float32Array(SR * 8);
  [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]].forEach((c, i) => chord(c, i * 2 * SR, major));
  const minor = new Float32Array(SR * 8);
  [[57, 60, 64], [62, 65, 69], [64, 67, 71], [57, 60, 64]].forEach((c, i) => chord(c, i * 2 * SR, minor));
  expect([findKey(major, SR), keyName('8B')]).toEqual(['8B', 'C major']);
  expect([findKey(minor, SR), keyName('8A')]).toEqual(['8A', 'A minor']);
});

test('loudness: reference tones read as the standard says', () => {
  const sine = Float32Array.from({ length: SR * 6 }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / SR));
  const silent = new Float32Array(sine.length);
  expect(lufs(sine, silent, SR)).toBeCloseTo(-3.01, 1);
  expect(loudness(sine, sine, SR)).toBeCloseTo(-3.01, 1);
  expect(loudness(sine.map((v) => v * 0.1), sine.map((v) => v * 0.1), SR)).toBeCloseTo(-23.01, 1);
});

test('silence and very short files do not break the analysis', () => {
  for (const n of [0, 100, SR]) {
    const { analysis } = analyse(new Float32Array(n), new Float32Array(n), SR);
    expect(Number.isFinite(analysis.grid.bpm)).toBe(true);
  }
});

test('B4 at least ten practice tracks in the styles he listens to, with true stems that add up', () => {
  expect(SONGS.length).toBeGreaterThanOrEqual(10);
  for (const [genre, tempos] of [['Hip-hop', [88, 92]], ['Pop', [100, 104]], ['Bollywood', [120, 124]], ['Marathi', [116]], ['House', [122, 126]]] as const) {
    for (const bpm of tempos) expect(SONGS.some((s) => s.genre === genre && s.bpm === bpm), `${genre} ${bpm}`).toBe(true);
  }
  expect(SONGS.some((s) => s.beatsPerBar === 6)).toBe(true);
  expect(SONGS.filter((s) => s.quieter >= 6)).toHaveLength(1);
  const { audio, sections } = compose(songBySlug('lezim-lane')!);
  expect(audio.stemQuality).toBe('true');
  expect(audio.parts.map((p) => p.stem).sort()).toEqual(['bass', 'drums', 'melody', 'vocal']);
  expect(new Set(sections).size).toBe(8);
  // The voice sings only in its sections, so the stem is truly separate.
  const vocal = audio.parts.find((p) => p.stem === 'vocal')!.channels[0]!;
  const phrase = (8 * 4 * 60) / 116;
  const energy = (k: number): number => { let s = 0; for (let i = Math.round((k + 0.2) * phrase * SR); i < (k + 0.8) * phrase * SR; i++) s += vocal[i]! ** 2; return s; };
  expect(energy(0)).toBe(0);
  expect(energy(2)).toBeGreaterThan(1e6);
});
