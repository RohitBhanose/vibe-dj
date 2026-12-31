import { OWN, PAIR } from '@/shared/tuning';
import { baseTitle, sameArtist } from './names';
import { familyWords, feel, type Family } from './vibe';
import type { Vibe } from './types';

/** A song of the playlist with everything that is known about it. */
export interface Song {
  id: string;
  title: string;
  artist: string;
  /** The player's own file, when they have the song. */
  file: string | null;
  bpm: number | null;
  key: string | null;
  kind: Family | null;
  vibe: Vibe | null;
  /** Tempo and key were not measured on the player's file but told by a service. */
  told: boolean;
}

export type PairKind = 'mix' | 'mashup';
export interface Pair {
  id: string;
  kind: PairKind;
  /** The song that plays first. In a mashup, the one that gives the music. */
  a: Song;
  /** The song that joins. In a mashup, the one that gives the voice. */
  b: Song;
  score: number;
  /** Why they go together, in a few words each. */
  why: string[];
}

/** How far the second tempo has to move to meet the first, as a share. Half and double time count as the same. */
export function tempoGap(a: number, b: number): { gap: number; times: 0.5 | 1 | 2 } {
  return ([1, 0.5, 2] as const).map((times) => ({ times, gap: Math.abs((b * times) / a - 1) })).reduce((x, y) => (y.gap < x.gap ? y : x));
}

/** How well two Camelot keys suit each other, 0 to 1. */
export function keyFit(a: string, b: string): number {
  const [m, n] = [Number.parseInt(a, 10), Number.parseInt(b, 10)];
  const around = Math.min((m - n + 12) % 12, (n - m + 12) % 12);
  const sameLetter = a.at(-1) === b.at(-1);
  if (around === 0) return sameLetter ? 1 : 0.9;
  if (around === 1) return sameLetter ? 0.85 : 0.5;
  return around === 2 && sameLetter ? 0.4 : 0.1;
}

const keyWords = (a: string, b: string, fit: number): string => (fit === 1 ? `same key, ${a}` : fit >= PAIR.key ? `keys that fit, ${a} and ${b}` : `keys ${a} and ${b}, so keep the blend short`);
const round = (bpm: number): number => Math.round(bpm);

function moodWords(a: Song, b: Song): string {
  const kind = a.kind && b.kind ? (a.kind === b.kind ? `both ${familyWords(a.kind)}` : `${familyWords(a.kind)} and ${familyWords(b.kind)}`) : '';
  if (!a.vibe || !b.vibe) return `${kind}, mood not known`;
  const energy = (a.vibe.energy + b.vibe.energy) / 2;
  const mood = energy > 0.68 ? 'both lively' : energy < 0.45 ? 'both calm' : 'a similar mood';
  return `${kind}, ${mood}`;
}

/** Two recordings of one song are not a pair. */
const same = (a: Song, b: Song): boolean => baseTitle(a.title) === baseTitle(b.title) && (a.artist === '' || b.artist === '' || sameArtist(a.artist, b.artist));

/** Everything two songs could do together. Nothing when they do not suit each other, or when nobody can tell. */
export function pairOf(a: Song, b: Song): Pair[] {
  if (a.bpm === null || b.bpm === null || same(a, b)) return [];
  const vibe = feel(a, b);
  if (vibe === null || vibe < PAIR.vibe) return [];
  const { gap, times } = tempoGap(a.bpm, b.bpm);
  if (gap > PAIR.mix) return [];
  const key = a.key && b.key ? keyFit(a.key, b.key) : null;
  const tempo = 1 - gap / PAIR.mix / 2;
  const speed = times === 1 ? (round(a.bpm) === round(b.bpm) ? `both ${round(a.bpm)} BPM` : `${round(a.bpm)} and ${round(b.bpm)} BPM`) : `${round(a.bpm)} and ${round(b.bpm)} BPM, one at half the beat`;
  const why = [moodWords(a, b), speed, ...(key === null ? ['key not known'] : [keyWords(a.key!, b.key!, key)])];
  const sum = (w: { vibe: number; tempo: number; key: number }): number => w.vibe * vibe + w.tempo * tempo + w.key * (key ?? 0.5);
  const id = [a.id, b.id].sort().join('+');
  const pairs: Pair[] = [{ id: `mix ${id}`, kind: 'mix', a, b, score: sum(PAIR.mixWeights), why }];
  const sings = (s: Song): boolean => (s.vibe?.instrumental ?? 0) < 0.5;
  if (key !== null && key >= PAIR.key && gap <= PAIR.mashup && (sings(a) || sings(b))) {
    // The one that makes people dance gives the music. A song without a singer always does.
    const beat = !sings(a) ? a : !sings(b) ? b : (a.vibe?.dance ?? 0.5) >= (b.vibe?.dance ?? 0.5) ? a : b;
    pairs.push({ id: `mashup ${id}`, kind: 'mashup', a: beat, b: beat === a ? b : a, score: sum(PAIR.mashupWeights), why });
  }
  return pairs;
}

export const allPairs = (songs: Song[]): Pair[] => songs.flatMap((a, i) => songs.slice(i + 1).flatMap((b) => pairOf(a, b))).sort((x, y) => y.score - x.score);

/** The best ones, without one song filling the whole list. */
export function bestPairs(pairs: Pair[], kind: PairKind, song: string | null): Pair[] {
  const fit = pairs.filter((p) => p.kind === kind && (song === null || p.a.id === song || p.b.id === song));
  if (song !== null) return fit.slice(0, PAIR.shown);
  const used = new Map<string, number>();
  return fit.filter((p) => {
    if ([p.a, p.b].some((s) => (used.get(s.id) ?? 0) >= PAIR.each)) return false;
    for (const s of [p.a, p.b]) used.set(s.id, (used.get(s.id) ?? 0) + 1);
    return true;
  }).slice(0, PAIR.shown);
}

/** What is missing before a song can be paired, or null when nothing is. */
export function lacking(s: Song): string | null {
  if (s.bpm !== null && s.kind !== null) return null;
  return s.bpm === null && s.kind === null ? 'Nothing known' : s.bpm === null ? 'Tempo not known' : 'Genre not known';
}

/** A tempo no song has comes from a wrong entry. */
export const plausible = (bpm: number): boolean => bpm >= OWN.slowest * 0.7 && bpm <= OWN.fastest * 1.25;
