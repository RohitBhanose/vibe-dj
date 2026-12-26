import type { BeatsPerBar } from '@/shared/types';
import type { Drum } from './drums';
import type { BassStyle, ToneStyle } from './tones';

/** One bar per string, 4 steps to the beat. X loud, x normal, o soft, - ghost, . rest. */
export type Pattern = Partial<Record<Drum, string[]>>;

export interface Kit {
  /** Beat 1 to the first phrase half, then the full groove, then what is added in a drop. */
  start: Pattern;
  groove: Pattern;
  lift: Pattern;
  fill: Pattern;
  /** Delay of every second step, as a part of a step. */
  swing: number;
  /** How far bass and melody dip under the kick. */
  pump: number;
  gains: Partial<Record<Drum, number>>;
}

export interface Song {
  slug: string;
  title: string;
  genre: string;
  bpm: number;
  beatsPerBar: BeatsPerBar;
  kit: Kit;
  chords: string[];
  /** Semitones from the key note. */
  key: number;
  scale: number[];
  bass: { style: BassStyle; line: string[] };
  comp: { style: ToneStyle; rhythm: string[]; level: number };
  hook: { style: ToneStyle; rhythm: string[]; octave: number };
  vocalRhythm: string[];
  /** Quieter than the others by this many dB. */
  quieter: number;
  startsOnVocal: boolean;
  seed: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
/** Raag Bhoop, the five notes of much Marathi folk song. */
const BHOOP = [0, 2, 4, 7, 9];
/** Raag Khamaj leans on the flat seventh. */
const KHAMAJ = [0, 2, 4, 5, 7, 9, 10];

const boombap: Kit = {
  swing: 0.24, pump: 0.15,
  gains: { kick: 1, snare: 0.8, hat: 0.3, openhat: 0.22, rim: 0.3, shaker: 0.16, tom: 0.7, crash: 0.34 },
  start: { kick: ['X.....x...x.....', 'X.....x..xx.....'], hat: ['x.o.x.o.x.o.x.o.'], rim: ['....x.......x...'] },
  groove: { kick: ['X.....x...x.....', 'X..x......x..x..'], snare: ['....X.......X..-', '....X..-....X...'], hat: ['x.o.x.o-x.o.x.o.', 'x.o.x.o.x-o.x.oo'] },
  lift: { openhat: ['..............x.', '......x.......x.'], shaker: ['o-o-o-o-o-o-o-o-'] },
  fill: { kick: ['X.....x.x.......'], snare: ['....X..-..x.xxXX'], tom: ['........x.x..x..'], hat: ['x.o.x.o.........'] },
};
const trap: Kit = {
  swing: 0.06, pump: 0.2,
  gains: { softkick: 1, clap: 0.62, snare: 0.35, hat: 0.27, openhat: 0.2, rim: 0.26, tom: 0.7, crash: 0.34 },
  start: { softkick: ['X.........x.....', 'X.....x...x.....'], hat: ['x.x.x.x.x.x.x.x.'], rim: ['....x.......x...'] },
  groove: { softkick: ['X......x..x.....', 'X..x......x...x.'], clap: ['....X.......X...'], snare: ['....X.......X...'], hat: ['x.x.x.xxx.x.x.x.', 'x.x.xxx.x.x.xoxo'] },
  lift: { openhat: ['..x.......x.....', '..x...........x.'], rim: ['...o..o....o..o.'] },
  fill: { softkick: ['X......x........'], clap: ['....X.......X.XX'], hat: ['x.x.x.x.xoxoxoxo'], tom: ['..........x.x.x.'] },
};
const pop: Kit = {
  swing: 0.04, pump: 0.3,
  gains: { kick: 1, snare: 0.66, clap: 0.42, hat: 0.26, openhat: 0.2, shaker: 0.17, tom: 0.75, crash: 0.36 },
  start: { kick: ['X.......X.......', 'X.......X.x.....'], shaker: ['xoxoxoxoxoxoxoxo'], hat: ['x...x...x...x...'] },
  groove: { kick: ['X.......X.x.....', 'X.....x.X.......'], snare: ['....X.......X...'], clap: ['....x.......x...'], hat: ['x.x.x.x.x.x.x.x.'] },
  lift: { openhat: ['..x...x...x...x.'], shaker: ['xoxoxoxoxoxoxoxo'] },
  fill: { kick: ['X.......X.......'], snare: ['....X...x.x.xxXX'], tom: ['..........x..x..'], hat: ['x.x.x.x.........'] },
};
const house: Kit = {
  swing: 0.1, pump: 0.55,
  gains: { housekick: 1, clap: 0.52, hat: 0.24, openhat: 0.3, shaker: 0.17, rim: 0.22, tom: 0.65, crash: 0.36 },
  start: { housekick: ['X...X...X...X...'], hat: ['..x...x...x...x.'], rim: ['...o..o....o....'] },
  groove: { housekick: ['X...X...X...X...'], clap: ['....X.......X...'], openhat: ['..x...x...x...x.'], shaker: ['xoxoxoxoxoxoxoxo'] },
  lift: { hat: ['xoxoxoxoxoxoxoxo'], rim: ['x..x..x...x.x...'] },
  fill: { housekick: ['X...X...X.......'], clap: ['....X.......XXXX'], openhat: ['..x...x.........'], tom: ['........x..x..x.'] },
};
/** The bhangra chaal: bass on the one, the answer pulling into the next beat, the thin stick swinging on top. */
const dhol: Kit = {
  swing: 0.3, pump: 0.32,
  gains: { housekick: 0.92, dholbass: 0.72, dholtreble: 0.42, clap: 0.5, hat: 0.2, ghungroo: 0.2, tom: 0.6, crash: 0.36, shaker: 0.14 },
  start: { housekick: ['X...X...X...X...'], dholtreble: ['X.xxX.xxX.xxX.xx'] },
  groove: {
    housekick: ['X...X...X...X...'], dholbass: ['X.....x.X..x..x.', 'X.....x.X..x.xx.'], dholtreble: ['X.xxX.xxX.xxX.xx', 'X.xxX.xxX.xxXxxx'],
    clap: ['....X.......X...'],
  },
  lift: { ghungroo: ['..x...x...x...x.'], shaker: ['xoxoxoxoxoxoxoxo'] },
  fill: { housekick: ['X...X...X.......'], dholbass: ['X.....x.X.x.x.xx'], dholtreble: ['X.xxXxxxXxXxXXXX'], clap: ['....X.......X.X.'] },
};
/** Lezim: the tasha chatters, the big dhol walks, and the jingles answer on the off-beats. */
const lezim: Kit = {
  swing: 0.12, pump: 0.2,
  gains: { dholbass: 1, tasha: 0.4, lezim: 0.36, softkick: 0.55, clap: 0.34, manjeera: 0.13, tom: 0.6, crash: 0.3 },
  start: { dholbass: ['X...x...X...x...'], softkick: ['X...X...X...X...'], lezim: ['..x...x...x...x.'] },
  groove: {
    dholbass: ['X...x..xX...x.x.', 'X...x..xX..xx.x.'], softkick: ['X...X...X...X...'], tasha: ['X.xxX.xxX.xxXxxx', 'X.xxX.xxXxxxX.xx'],
    lezim: ['..x...x...x...x.'],
  },
  lift: { clap: ['....X.......X...'], manjeera: ['x...x...x...x...'], lezim: ['..xx..xx..xx..xx'] },
  fill: { dholbass: ['X...x...X.x.x.xx'], softkick: ['X...X...X.......'], tasha: ['X.xxXxxxXXXXXXXX'], lezim: ['..x...x.........'] },
};
/** Dadra, six matras: dha dhin na, na tin na. */
const dadra: Kit = {
  swing: 0.08, pump: 0.1,
  gains: { ge: 1, na: 0.5, tin: 0.48, softkick: 0.5, manjeera: 0.13, ghungroo: 0.17, shaker: 0.13, tom: 0.6, crash: 0.26 },
  start: { ge: ['X...o...............o...'], na: ['X.......x...x.......x...'], softkick: ['X...........o...........'] },
  groove: { ge: ['X...x...............o.x.', 'X...x...........x...o.x.'], na: ['X.......x.o.x.......x.o.', 'X.......x.oox.......x.oo'], tin: ['....x...........x.......'], softkick: ['X...........x...........'] },
  lift: { manjeera: ['x.......x...x.......x...'], ghungroo: ['............x...........'], shaker: ['x.o.x.o.x.o.x.o.x.o.x.o.'] },
  fill: { ge: ['X...x...x.x.x...x.x.x.xx'], na: ['X.......x.xxx.xxx.xxxxxx'], tin: ['....x...................'], softkick: ['X...........X...........'] },
};

const base = { beatsPerBar: 4 as BeatsPerBar, quieter: 0, startsOnVocal: false };

export const SONGS: Song[] = [
  {
    ...base, slug: 'night-bus-home', title: 'Night Bus Home', genre: 'Hip-hop', bpm: 88, kit: boombap, key: 5, scale: MINOR, seed: 11,
    chords: ['Fm9', 'Dbmaj7', 'Bbm7', 'C7'],
    bass: { style: 'round', line: ['r.....r...5.a...', 'r..r......o.5...'] },
    comp: { style: 'epiano', rhythm: ['x.....x...x.....', 'x.......x..x....'], level: 0.8 },
    hook: { style: 'bell', rhythm: ['x..x..x.....x...', 'x..x..x...x.....'], octave: 1 },
    vocalRhythm: ['x...x..x....x...', '..x...x.x.......'],
  },
  {
    ...base, slug: 'chai-and-chrome', title: 'Chai and Chrome', genre: 'Hip-hop', bpm: 92, kit: trap, key: 0, scale: MINOR, seed: 23,
    chords: ['Cm7', 'Abmaj7', 'Fm7', 'G7'],
    bass: { style: 'eight', line: ['r......r..r.....', 'r..r......r...a.'] },
    comp: { style: 'pluck', rhythm: ['x..x..x...x..x..'], level: 0.75 },
    hook: { style: 'flute', rhythm: ['x.....x.x.......', 'x...x.x.........'], octave: 1 },
    vocalRhythm: ['x.x...x...x.....', 'x.x...x.x.......'],
  },
  {
    ...base, slug: 'corner-shop-gold', title: 'Corner Shop Gold', genre: 'Hip-hop', bpm: 96, kit: boombap, key: 3, scale: DORIAN, seed: 37,
    chords: ['Ebm9', 'Ab7', 'Ebm7', 'Bbm7'],
    bass: { style: 'round', line: ['r..5..o...r..a..', 'r.....7...5.r...'] },
    comp: { style: 'organ', rhythm: ['..x...x...x...x.'], level: 0.7 },
    hook: { style: 'strings', rhythm: ['x.......x...x...', 'x.....x.........'], octave: 1 },
    vocalRhythm: ['..x.x...x..x....', 'x.....x...x.....'],
  },
  {
    ...base, slug: 'paper-boats', title: 'Paper Boats', genre: 'Pop', bpm: 100, kit: pop, key: 7, scale: MAJOR, seed: 41, quieter: 8,
    chords: ['G', 'D', 'Em7', 'Cadd9'],
    bass: { style: 'pluck', line: ['r.....r.r.....a.', 'r.....r.5.r.....'] },
    comp: { style: 'pluck', rhythm: ['x.x..x.xx.x..x..'], level: 0.8 },
    hook: { style: 'bell', rhythm: ['x...x.x...x.x...', 'x...x.x.........'], octave: 1 },
    vocalRhythm: ['x...x.x...x.....', 'x.x...x.........'],
  },
  {
    ...base, slug: 'monsoon-letters', title: 'Monsoon Letters', genre: 'Pop', bpm: 104, kit: pop, key: 2, scale: MAJOR, seed: 53,
    chords: ['Bm7', 'Gmaj7', 'D', 'A'],
    bass: { style: 'saw', line: ['r.r...r.r.r...a.', 'r.r...r.5.5.r...'] },
    comp: { style: 'pad', rhythm: ['x...............'], level: 0.8 },
    hook: { style: 'flute', rhythm: ['x..x..x.x...x...', 'x..x..x.........'], octave: 1 },
    vocalRhythm: ['x.x.x...x...x...', 'x...x.x.........'],
  },
  {
    ...base, slug: 'lezim-lane', title: 'Lezim Lane', genre: 'Marathi', bpm: 116, kit: lezim, key: 2, scale: BHOOP, seed: 67,
    chords: ['D', 'D', 'Bm', 'A'],
    bass: { style: 'round', line: ['r...5...r...5.a.', 'r...5...o...5...'] },
    comp: { style: 'harmonium', rhythm: ['x...x.x.x...x.x.'], level: 0.6 },
    hook: { style: 'harmonium', rhythm: ['x.x.x.xxx.x.x...', 'x.xxx.x.x.......'], octave: 1 },
    vocalRhythm: ['x...x.x.x...x...', 'x.x.x...x.......'],
  },
  {
    ...base, slug: 'dil-on-the-line', title: 'Dil on the Line', genre: 'Bollywood', bpm: 118, kit: dhol, key: 7, scale: MINOR, seed: 71, startsOnVocal: true,
    chords: ['Gm', 'Eb', 'F', 'Dm'],
    bass: { style: 'saw', line: ['r..r..r.r..r..a.', 'r..r..r.5..5.r..'] },
    comp: { style: 'strings', rhythm: ['x.......x.......'], level: 0.75 },
    hook: { style: 'strings', rhythm: ['x.x.xx.xx.x.x...', 'x.x.xx.xx.......'], octave: 1 },
    vocalRhythm: ['x...x...x.x.x...', 'x.x...x.........'],
  },
  {
    ...base, slug: 'front-row-baraat', title: 'Front Row Baraat', genre: 'Bollywood', bpm: 120, kit: dhol, key: 9, scale: DORIAN, seed: 83,
    chords: ['Am', 'G', 'F', 'G'],
    bass: { style: 'saw', line: ['r.rr..r.r.rr..a.', 'r.rr..r.5.5r..o.'] },
    comp: { style: 'pluck', rhythm: ['..x...x...x...x.'], level: 0.8 },
    hook: { style: 'harmonium', rhythm: ['x.xxx.x.x.xxx...', 'x.xxx.x.x.x.....'], octave: 1 },
    vocalRhythm: ['x.x...x.x...x...', 'x.x.x...x.......'],
  },
  {
    ...base, slug: 'glass-garden', title: 'Glass Garden', genre: 'House', bpm: 122, kit: house, key: 2, scale: MINOR, seed: 97,
    chords: ['Dm9', 'Bbmaj7', 'Gm9', 'Am7'],
    bass: { style: 'pluck', line: ['..r...r..rr...o.', '..r...r..r5...r.'] },
    comp: { style: 'organ', rhythm: ['x..x..x...x..x..'], level: 0.85 },
    hook: { style: 'bell', rhythm: ['x..x..x..x..x...', 'x..x..x.........'], octave: 1 },
    vocalRhythm: ['x.....x...x.....', 'x...x.x.........'],
  },
  {
    ...base, slug: 'lift-the-lights', title: 'Lift the Lights', genre: 'Bollywood', bpm: 124, kit: dhol, key: 4, scale: MINOR, seed: 101,
    chords: ['Em', 'C', 'D', 'Bm7'],
    bass: { style: 'saw', line: ['r..r..r.r..r..r.', 'r..r..r.o..5..a.'] },
    comp: { style: 'strings', rhythm: ['x...x...x...x...'], level: 0.7 },
    hook: { style: 'pluck', rhythm: ['x.xxx.xxx.xxx.x.', 'x.xxx.xxx.x.....'], octave: 1 },
    vocalRhythm: ['x.x.x...x.x.....', 'x...x.x.x.......'],
  },
  {
    ...base, slug: 'last-local', title: 'Last Local', genre: 'House', bpm: 126, kit: house, key: 6, scale: MINOR, seed: 113,
    chords: ['F#m7', 'Dmaj7', 'Bm7', 'C#m7'],
    bass: { style: 'saw', line: ['..r...r...r...r.', '..r...r...r.o.a.'] },
    comp: { style: 'pluck', rhythm: ['x..x..x..x..x.x.'], level: 0.85 },
    hook: { style: 'strings', rhythm: ['x.....x.....x...', 'x.....x.........'], octave: 1 },
    vocalRhythm: ['x...x...x.x.....', 'x.x...x.........'],
  },
  {
    ...base, slug: 'river-swing', title: 'River Swing', genre: 'Marathi', bpm: 108, beatsPerBar: 6, kit: dadra, key: 7, scale: KHAMAJ, seed: 127,
    chords: ['G', 'C', 'G7', 'D'],
    bass: { style: 'round', line: ['r.......5...r.......5.a.', 'r.......5...o.......5...'] },
    comp: { style: 'harmonium', rhythm: ['x.......x...x.......x...'], level: 0.62 },
    hook: { style: 'flute', rhythm: ['x...x.x.x...x.......x...', 'x...x.x.x...............'], octave: 1 },
    vocalRhythm: ['x.......x...x.......x...', 'x...x...x...............'],
  },
];
