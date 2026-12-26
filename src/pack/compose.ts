import { simpleGrid } from '@/shared/music';
import type { AudioPart, Grid, StemName, TrackAudio } from '@/shared/types';
import { addInto, drive, filter, peak, Random, SR } from './dsp';
import { DrumKit, riser, type Drum } from './drums';
import type { Pattern, Song } from './songs';
import { bass, sing, tone, type SungNote, type ToneStyle, type Vowel } from './tones';

export type Section = 'intro' | 'groove' | 'vocal' | 'break' | 'drop' | 'vocal2' | 'drop2' | 'outro';
const ARRANGEMENT: Section[] = ['intro', 'groove', 'vocal', 'break', 'drop', 'vocal2', 'drop2', 'outro'];
const VOCAL_FIRST: Section[] = ['vocal', 'groove', 'break', 'drop', 'vocal2', 'drop2', 'outro'];
const BARS = 8;

export interface Composition { song: Song; grid: Grid; audio: TrackAudio; sections: Section[]; duration: number }

const LEVELS: Record<string, number> = { X: 1, x: 0.8, o: 0.52, '-': 0.26 };
const NOTES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const QUALITIES: Record<string, number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], m7: [0, 3, 7, 10], m9: [0, 3, 7, 10, 14], maj7: [0, 4, 7, 11], 7: [0, 4, 7, 10], add9: [0, 4, 7, 14],
};

interface Chord { root: number; tones: number[] }
function parseChord(symbol: string): Chord {
  const match = /^([A-G])([#b]?)(.*)$/.exec(symbol)!;
  const root = (NOTES[match[1]!]! + (match[2] === '#' ? 1 : match[2] === 'b' ? 11 : 0)) % 12;
  return { root, tones: QUALITIES[match[3]!]!.map((t) => (root + t) % 12) };
}

/** Choose the octave of every chord tone that moves the hands least from the chord before. */
function voice(chords: Chord[]): number[][] {
  let centre = 62;
  return chords.map((chord) => {
    const notes = chord.tones.map((t) => t + 12 * Math.round((centre - t) / 12)).sort((a, b) => a - b);
    for (let i = 1; i < notes.length; i++) if (notes[i]! - notes[i - 1]! < 2) notes[i]! += 12;
    centre = 0.6 * centre + 0.4 * (notes.reduce((a, b) => a + b, 0) / notes.length);
    centre = Math.min(65, Math.max(59, centre));
    return notes.sort((a, b) => a - b);
  });
}

interface MelodyNote { midi: number; step: number; steps: number; strong: boolean }

/** A two-bar motif stated, answered, repeated and brought home, over eight bars. Strong beats land on the chord. */
function melody(song: Song, chords: Chord[], rhythm: string[], centre: number, random: Random, perBar: number): MelodyNote[] {
  const ladder: number[] = [];
  for (let midi = centre - 10; midi <= centre + 11; midi++) if (song.scale.includes((((midi - song.key) % 12) + 12) % 12)) ladder.push(midi);
  const chordAt = (bar: number): Chord => chords[Math.floor((bar / BARS) * chords.length)]!;
  const nearestTone = (index: number, chord: Chord): number => {
    for (let d = 0; d < ladder.length; d++) {
      for (const k of [index - d, index + d]) if (ladder[k] !== undefined && chord.tones.includes(ladder[k] % 12)) return k;
    }
    return index;
  };
  const motifs = [0, 1].map(() => {
    let last = 0;
    return Array.from({ length: 40 }, () => {
      const move = random.pick([-2, -1, -1, 0, 1, 1, 2, 3]) - Math.sign(last) * (Math.abs(last) > 3 ? 2 : 0);
      last += move;
      return move;
    });
  });
  const notes: MelodyNote[] = [];
  let index = Math.floor(ladder.length / 2);
  for (let bar = 0; bar < BARS; bar++) {
    if (bar % 2 === 0) index = nearestTone(Math.floor(ladder.length / 2) + (bar === 4 ? 2 : bar === 6 ? 1 : 0), chordAt(bar));
    const moves = motifs[bar === 6 || bar === 7 ? 1 : 0]!;
    const text = rhythm[bar % rhythm.length]!;
    let count = bar % 2 === 0 ? 0 : 16;
    for (let step = 0; step < perBar; step++) {
      if (text[step] === '.' || text[step] === undefined) continue;
      const strong = step % 8 === 0;
      index = Math.min(ladder.length - 1, Math.max(0, index + moves[count++]!));
      if (strong) index = nearestTone(index, chordAt(bar));
      let until = step + 1;
      while (until < perBar && text[until] === '.') until++;
      notes.push({ midi: ladder[index]!, step: bar * perBar + step, steps: until - step, strong });
    }
  }
  const last = notes.at(-1)!;
  let home = last.midi;
  for (let d = 0; d < 7; d++) { const c = [last.midi - d, last.midi + d].find((m) => (((m - song.key) % 12) + 12) % 12 === 0); if (c !== undefined) { home = c; break; } }
  last.midi = home;
  return notes;
}

/** A little silence before the first beat, different for every song, as in real files. */
const firstBeatOf = (song: Song): number => 0.08 + new Random(song.seed + 9000).next() * 0.25;

/** What a song will be like, without composing it. */
export function outline(song: Song): { grid: Grid; duration: number; sections: Section[] } {
  const sections = song.startsOnVocal ? VOCAL_FIRST : ARRANGEMENT;
  const first = firstBeatOf(song);
  return { sections, grid: simpleGrid(song.bpm, first, song.beatsPerBar), duration: first + (sections.length * BARS * song.beatsPerBar * 60) / song.bpm + 1.2 };
}

export function compose(song: Song): Composition {
  const random = new Random(song.seed);
  const perBar = song.beatsPerBar * 4;
  const step = 15 / song.bpm;
  const first = firstBeatOf(song);
  const sections = song.startsOnVocal ? VOCAL_FIRST : ARRANGEMENT;
  const bars = sections.length * BARS;
  const duration = first + bars * perBar * step + 1.2;
  const length = Math.round(duration * SR);
  const at = (steps: number): number => (first + (steps + (Math.floor(steps) % 2 === 1 ? song.kit.swing : 0)) * step) * SR;
  const straight = (steps: number): number => (first + steps * step) * SR;

  const stems: Record<'drums' | 'bass' | 'vocal' | 'left' | 'right', Float32Array> = {
    drums: new Float32Array(length), bass: new Float32Array(length), vocal: new Float32Array(length),
    left: new Float32Array(length), right: new Float32Array(length),
  };
  const kit = new DrumKit(song.seed * 31);
  const chords = song.chords.map(parseChord);
  const voicings = voice(chords);
  const chordIndex = (bar: number): number => Math.floor((bar / BARS) * chords.length);
  const kicks: number[] = [];

  // Drums
  const play = (pattern: Pattern, bar: number, inPhrase: number, level: number, only?: (drum: Drum) => boolean): void => {
    for (const [name, lines] of Object.entries(pattern) as [Drum, string[]][]) {
      if (only && !only(name)) continue;
      const line = lines[inPhrase % lines.length]!;
      const loose = ['hat', 'shaker', 'openhat', 'ghungroo', 'manjeera', 'lezim', 'tasha', 'dholtreble', 'na'].includes(name);
      for (let s = 0; s < perBar; s++) {
        const hit = LEVELS[line[s] ?? '.'];
        if (hit === undefined) continue;
        const late = loose && s % 4 !== 0 ? random.both() * 0.0028 * SR : 0;
        const position = at(bar * perBar + s) + late;
        addInto(stems.drums, kit.get(name, bar * 7 + s * 3), position, hit * level * (song.kit.gains[name] ?? 0.4) * (loose ? random.range(0.82, 1.05) : random.range(0.95, 1.02)));
        if (['kick', 'softkick', 'housekick'].includes(name) && hit > 0.6) kicks.push(position);
      }
    }
  };
  const isLow = (d: Drum): boolean => ['kick', 'softkick', 'housekick', 'dholbass', 'ge'].includes(d);
  sections.forEach((section, index) => {
    for (let k = 0; k < BARS; k++) {
      const bar = index * BARS + k;
      const lastBar = k === BARS - 1;
      if (section === 'intro') { if (lastBar) play(song.kit.fill, bar, k, 0.95); else play(k < 4 ? song.kit.start : song.kit.groove, bar, k, 0.95); }
      else if (section === 'break') {
        // The floor drops out: only light percussion, then a build.
        play(song.kit.start, bar, k, 0.5, (d) => !isLow(d));
        if (k >= 6) for (let s = 0; s < perBar; s += k === 7 ? 1 : 2) addInto(stems.drums, kit.get(song.kit.gains.clap ? 'clap' : 'na', s), at(bar * perBar + s), 0.12 + 0.3 * (((k - 6) * perBar + s) / (2 * perBar)));
      } else if (section === 'outro') { if (lastBar) play(song.kit.start, bar, k, 0.9); else play(k < 4 ? song.kit.groove : song.kit.start, bar, k, 0.95); }
      else {
        play(lastBar ? song.kit.fill : song.kit.groove, bar, k, 1);
        if (!lastBar && (section === 'drop' || section === 'drop2' || (section === 'vocal2' && k >= 4))) play(song.kit.lift, bar, k, 1);
      }
      if (k === 0 && index > 0 && section !== 'break') addInto(stems.drums, kit.get('crash', index), straight(bar * perBar), song.kit.gains.crash ?? 0.3);
    }
    if (section === 'break') {
      const rise = riser(perBar * 2 * step, new Random(song.seed + 5));
      for (const side of [stems.left, stems.right]) addInto(side, rise, straight((index * BARS + 6) * perBar), 0.16);
    }
  });

  // Bass
  const bassNotes = new Map<string, Float32Array>();
  const low = (root: number): number => { let m = root + 24; while (m < 29) m += 12; while (m > 40) m -= 12; return m; };
  sections.forEach((section, index) => {
    if (section === 'intro' || section === 'break') return;
    for (let k = 0; k < (section === 'outro' ? 4 : BARS); k++) {
      const bar = index * BARS + k;
      const line = song.bass.line[k % song.bass.line.length]!;
      const chord = chords[chordIndex(k)]!;
      const next = chords[chordIndex((k + 1) % BARS)]!;
      for (let s = 0; s < perBar; s++) {
        const mark = line[s];
        if (mark === undefined || mark === '.') continue;
        let until = s + 1;
        while (until < perBar && line[until] === '.') until++;
        const root = low(chord.root);
        const third = chord.tones[1]! - chord.root;
        const goal = low(next.root);
        const midi = mark === '5' ? root + 7 : mark === 'o' ? root + 12 : mark === '3' ? root + ((third + 12) % 12) : mark === '7' ? root + 10
          : mark === 'a' ? goal + (goal > root ? -2 : 2) : root;
        const held = Math.min(until - s, song.bass.style === 'eight' ? 7 : 5) * step * 0.92;
        const slide = song.bass.style === 'eight' && until - s >= 5 && k % 4 === 3 ? midi + 12 : null;
        const key = `${midi}:${held.toFixed(3)}:${slide ?? ''}`;
        let note = bassNotes.get(key);
        if (!note) { note = bass(song.bass.style, midi, held, slide); bassNotes.set(key, note); }
        addInto(stems.bass, note, at(bar * perBar + s), s === 0 ? 1 : random.range(0.82, 0.95));
      }
    }
  });

  // Chords, hook and pads
  const toneCache = new Map<string, [Float32Array, Float32Array]>();
  const strike = (style: ToneStyle, midi: number, held: number, position: number, gain: number, pan = 0): void => {
    const key = `${style}:${midi}:${held.toFixed(3)}`;
    let pair = toneCache.get(key);
    if (!pair) { pair = tone(style, midi, held, new Random(song.seed + midi * 17)); toneCache.set(key, pair); }
    addInto(stems.left, pair[0], position, gain * (1 - pan * 0.5));
    addInto(stems.right, pair[1], position, gain * (1 + pan * 0.5));
  };
  const hook = melody(song, chords, song.hook.rhythm, 67 + song.hook.octave * 4, new Random(song.seed + 300), perBar);
  sections.forEach((section, index) => {
    const start = index * BARS * perBar;
    const comping = { intro: 0, groove: 1, vocal: 0.75, break: 0, drop: 1, vocal2: 0.8, drop2: 1, outro: 0 }[section];
    for (let k = 0; k < BARS && comping > 0; k++) {
      const rhythm = song.comp.rhythm[k % song.comp.rhythm.length]!;
      const notes = voicings[chordIndex(k)]!;
      for (let s = 0; s < perBar; s++) {
        if ((rhythm[s] ?? '.') === '.') continue;
        let until = s + 1;
        while (until < perBar && (rhythm[until] ?? '.') === '.') until++;
        const held = (until - s) * step * (song.comp.style === 'pad' || song.comp.style === 'strings' ? 1 : 0.8);
        // Fingers never land together: spread the chord by a few ms.
        notes.forEach((midi, n) => strike(song.comp.style, midi, held, at(start + k * perBar + s) + n * 0.004 * SR, 0.46 * comping * song.comp.level * random.range(0.88, 1.06), (n / Math.max(1, notes.length - 1)) * 1.1 - 0.55));
      }
    }
    if (section === 'break') {
      for (let k = 0; k < BARS; k += 2) voicings[chordIndex(k)]!.forEach((midi, n) => strike('pad', midi, perBar * 2 * step * 0.97, straight(start + k * perBar), 0.24, n % 2 === 0 ? -0.6 : 0.6));
    }
    if (section === 'drop' || section === 'drop2' || section === 'break') {
      for (const note of hook) {
        if (section === 'break' && note.step >= perBar * 6) continue;
        const position = at(start + note.step);
        const held = Math.min(note.steps, 6) * step * 0.9;
        strike(song.hook.style, note.midi, held, position, (section === 'break' ? 0.26 : 0.36) * (note.strong ? 1 : 0.86), 0.12);
        if (section === 'drop2') strike(song.hook.style, note.midi - 12, held, position, 0.17, -0.5);
        // A dotted echo on the other side gives the hook some room.
        if (section !== 'drop2') strike(song.hook.style, note.midi, held, position + 3 * step * SR, 0.09, -0.8);
      }
    }
  });

  // Voice
  const vowels: Vowel[] = ['a', 'o', 'e', 'a', 'i', 'a', 'u', 'o'];
  sections.forEach((section, index) => {
    if (section !== 'vocal' && section !== 'vocal2') return;
    const lineRandom = new Random(song.seed + 701);
    const line = melody(song, chords, song.vocalRhythm, section === 'vocal' ? 64 : 66, lineRandom, perBar);
    const notes: SungNote[] = line.map((n, i) => {
      const before = line[i - 1];
      const fresh = !before || n.step - before.step > 5 || n.step % perBar === 0 || i % 3 === 0;
      return {
        midi: n.midi, start: ((n.step + (n.step % 2 === 1 ? song.kit.swing : 0)) * step), length: Math.min(n.steps, 9) * step * (n.steps > 5 ? 0.82 : 0.97),
        vowel: vowels[(i + Math.floor(i / 5)) % vowels.length]!, fresh,
      };
    });
    addInto(stems.vocal, sing(notes, BARS * perBar * step + 0.4, new Random(song.seed + index), song.genre === 'Hip-hop' ? 0.03 : 0.05), straight(index * BARS * perBar), 1);
  });

  // Mix: bring every stem to a set loudness, then make room for the kick, then set the level of the whole.
  filter(stems.vocal, 'high', 150);
  filter(stems.left, 'high', 170);
  filter(stems.right, 'high', 170);
  filter(stems.bass, 'low', 3800);
  balance([stems.drums], -16.5);
  balance([stems.bass], -17.5);
  balance([stems.left, stems.right], -23);
  balance([stems.vocal], -24.5);
  const depth = song.kit.pump;
  kicks.sort((a, b) => a - b);
  for (const [data, amount] of [[stems.bass, depth], [stems.left, depth * 0.8], [stems.right, depth * 0.8]] as const) {
    let k = 0;
    for (let i = 0; i < length; i++) {
      while (k + 1 < kicks.length && kicks[k + 1]! <= i) k++;
      const since = i - (kicks[k] ?? 1e12);
      if (since >= 0 && since < 0.4 * SR) data[i]! *= 1 - amount * Math.min(1, since / 130) * Math.exp(-since / (0.095 * SR));
    }
  }
  const drumPeak = peak(stems.drums);
  if (drumPeak > 0) { for (let i = 0; i < length; i++) stems.drums[i]! /= drumPeak; drive(stems.drums, 1.5); for (let i = 0; i < length; i++) stems.drums[i]! *= drumPeak * 0.8; }

  const mixL = new Float32Array(length);
  const mixR = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const centre = stems.drums[i]! + stems.bass[i]! + stems.vocal[i]!;
    mixL[i] = centre + stems.left[i]!;
    mixR[i] = centre + stems.right[i]!;
  }
  const top = Math.max(peak(mixL), peak(mixR));
  const scale = Math.min(10 ** (-14.5 / 20) / loudHalf([mixL, mixR]), 0.6 / top) * 10 ** (-song.quieter / 20);
  const pack = (data: Float32Array): Int16Array => {
    const out = new Int16Array(length);
    for (let i = 0; i < length; i++) out[i] = Math.round(data[i]! * scale * 32767);
    return out;
  };
  const part = (stem: StemName, channels: Float32Array[]): AudioPart => ({ stem, channels: channels.map(pack) });
  return {
    song, sections, duration, grid: simpleGrid(song.bpm, first, song.beatsPerBar),
    audio: {
      sampleRate: SR, length, stemQuality: 'true',
      parts: [part('vocal', [stems.vocal]), part('drums', [stems.drums]), part('bass', [stems.bass]), part('melody', [stems.left, stems.right])],
    },
  };
}

/** RMS of the louder half of 0.4 s blocks. */
function loudHalf(channels: Float32Array[]): number {
  const size = Math.round(0.4 * SR);
  const blocks: number[] = [];
  for (let start = 0; start + size <= channels[0]!.length; start += size) {
    let sum = 0;
    for (const data of channels) for (let i = start; i < start + size; i++) sum += data[i]! * data[i]!;
    blocks.push(sum / (size * channels.length));
  }
  blocks.sort((a, b) => b - a);
  const half = blocks.slice(0, Math.max(1, Math.floor(blocks.length / 2)));
  return Math.sqrt(half.reduce((a, b) => a + b, 0) / half.length);
}

function balance(channels: Float32Array[], db: number): void {
  const level = loudHalf(channels);
  if (level < 1e-6) return;
  const gain = 10 ** (db / 20) / level;
  for (const data of channels) for (let i = 0; i < data.length; i++) data[i]! *= gain;
}
