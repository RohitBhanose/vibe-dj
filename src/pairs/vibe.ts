import { PAIR } from '@/shared/tuning';
import type { Vibe } from './types';

/** Genres that belong together, from the many names that tags and shops use. */
export const FAMILIES = ['hiphop', 'rnb', 'pop', 'dance', 'punjabi', 'film', 'latin', 'reggae', 'rock', 'folk', 'jazz', 'calm', 'ghazal', 'devotional', 'raga', 'classical'] as const;
export type Family = (typeof FAMILIES)[number];

/** The same in the middle of a sentence. */
export const familyWords = (f: Family): string => (['rnb', 'latin', 'punjabi', 'raga'].includes(f) ? FAMILY_NAMES[f] : FAMILY_NAMES[f].replace(/^./, (c) => c.toLowerCase()).replace('sufi', 'Sufi'));

export const FAMILY_NAMES: Record<Family, string> = {
  hiphop: 'Hip-hop', rnb: 'R&B and soul', pop: 'Pop', dance: 'Dance', punjabi: 'Punjabi', film: 'Film songs', latin: 'Latin', reggae: 'Reggae and dancehall', rock: 'Rock', folk: 'Folk', jazz: 'Jazz and blues',
  calm: 'Calm', ghazal: 'Ghazal and Sufi', devotional: 'Devotional', raga: 'Indian classical', classical: 'Classical',
};

/** The first line that fits wins, so the narrow ones stand before the wide ones. */
const NAMES: [RegExp, Family][] = [
  [/indian classical|hindustani|carnatic|karnatak|\braa?ga?s?\b|khayal|dhrupad|thumri/i, 'raga'],
  [/hip.?hop|\brap\b|\btrap\b|\bdrill\b|grime/i, 'hiphop'],
  [/devotional|spiritual|bhajan|kirtan|bhakti|aarti|gospel|christian|worship|mantra|religious|islamic/i, 'devotional'],
  [/ghazal|sufi|qawwali/i, 'ghazal'],
  [/punjabi|bhangra/i, 'punjabi'],
  [/reggaeton|latin|salsa|bachata|urbano|cumbia|samba|afrobeat|amapiano|afro/i, 'latin'],
  [/reggae|dancehall|\bska\b/i, 'reggae'],
  [/rock|metal|punk|grunge|alternative/i, 'rock'],
  [/r\s?(&|and|n|’n’|'n')\s?b\b|soul|funk/i, 'rnb'],
  [/ambient|new age|easy listening|lo-?fi|chill|meditation|sleep|relax/i, 'calm'],
  [/dance|house|techno|trance|\bedm\b|electro|dubstep|drum.{0,5}bass|\bdnb\b|disco|garage|hardstyle|\bclub\b/i, 'dance'],
  [/jazz|blues|swing/i, 'jazz'],
  [/bollywood|filmi?\b|soundtrack|tollywood|kollywood|tamil|telugu|marathi|malayalam|kannada|bengali|bhojpuri|gujarati|haryanvi|regional indian/i, 'film'],
  [/classical|opera|orchestra|baroque|choral|symphon|chamber/i, 'classical'],
  [/folk|acoustic|singer|country|americana/i, 'folk'],
  [/pop|indie/i, 'pop'],
];
/** Shops put very different songs into these, so any narrower name counts more. */
const VAGUE = /soundtrack|^indian pop$|^pop$|easy listening|new age|regional indian|alternative/i;
/** Some songs say in their title what they are, whatever the shop filed them under. */
const TITLES: [RegExp, Family][] = [
  [/\b(raa?g|raga|raagam|alaa?p|khayal|bandish|thumri|dhrupad|tarana)\b/i, 'raga'],
  [/\b(chalisa|aarti|arti|bhajan|mantra|stotram?|abhang|kirtan|gayatri|suprabhatam?)\b/i, 'devotional'],
];

export const familyOf = (genre: string): Family | null => NAMES.find(([test]) => test.test(genre))?.[1] ?? null;

/** What kind of song it is, from its title and every genre somebody gave it. Null when nobody says anything useful. */
export function kindOf(title: string, genres: string[]): Family | null {
  const told = TITLES.find(([test]) => test.test(title))?.[1];
  // "Raag" in the name of a remix or a rap song does not make it classical.
  const all = genres.flatMap((g) => { const family = familyOf(g); return family ? [{ family, weight: VAGUE.test(g) ? 0.3 : 1 }] : []; });
  const votes = new Map<Family, number>();
  for (const { family, weight } of all) votes.set(family, (votes.get(family) ?? 0) + weight);
  const best = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  if (told && (best === null || !['hiphop', 'dance', 'rock', 'punjabi'].includes(best))) return told;
  return best;
}

/** How well two kinds of music go together, 0 to 1. What is not listed is 0.3. */
const CLOSE: Record<string, number> = {
  'hiphop rnb': 0.85, 'hiphop punjabi': 0.8, 'hiphop pop': 0.7, 'hiphop dance': 0.7, 'hiphop reggae': 0.75, 'hiphop latin': 0.7, 'hiphop film': 0.6, 'hiphop rock': 0.45, 'hiphop jazz': 0.45, 'hiphop calm': 0.35, 'hiphop folk': 0.25,
  'hiphop ghazal': 0.1, 'hiphop devotional': 0.05, 'hiphop raga': 0, 'hiphop classical': 0.05,
  'rnb pop': 0.85, 'rnb dance': 0.65, 'rnb punjabi': 0.65, 'rnb reggae': 0.6, 'rnb latin': 0.65, 'rnb film': 0.6, 'rnb jazz': 0.65, 'rnb calm': 0.5, 'rnb rock': 0.45, 'rnb folk': 0.45, 'rnb ghazal': 0.25, 'rnb devotional': 0.1, 'rnb raga': 0.1, 'rnb classical': 0.15,
  'pop dance': 0.85, 'pop latin': 0.8, 'pop punjabi': 0.75, 'pop film': 0.75, 'pop reggae': 0.65, 'pop rock': 0.65, 'pop folk': 0.6, 'pop calm': 0.5, 'pop jazz': 0.5, 'pop ghazal': 0.35, 'pop devotional': 0.15, 'pop raga': 0.15, 'pop classical': 0.2,
  'dance latin': 0.8, 'dance punjabi': 0.75, 'dance film': 0.65, 'dance reggae': 0.65, 'dance rock': 0.45, 'dance jazz': 0.35, 'dance calm': 0.4, 'dance folk': 0.25, 'dance ghazal': 0.1, 'dance devotional': 0.05, 'dance raga': 0, 'dance classical': 0.1,
  'punjabi film': 0.8, 'punjabi latin': 0.7, 'punjabi reggae': 0.65, 'punjabi rock': 0.35, 'punjabi folk': 0.45, 'punjabi jazz': 0.25, 'punjabi calm': 0.25, 'punjabi ghazal': 0.2, 'punjabi devotional': 0.1, 'punjabi raga': 0.05, 'punjabi classical': 0.05,
  'film latin': 0.55, 'film reggae': 0.45, 'film rock': 0.45, 'film folk': 0.6, 'film jazz': 0.35, 'film calm': 0.45, 'film ghazal': 0.65, 'film classical': 0.2,
  'latin reggae': 0.8, 'latin rock': 0.4, 'latin folk': 0.4, 'latin jazz': 0.5, 'latin calm': 0.25, 'latin ghazal': 0.15, 'latin devotional': 0.1, 'latin raga': 0.05, 'latin classical': 0.1,
  'reggae rock': 0.5, 'reggae folk': 0.45, 'reggae jazz': 0.4, 'reggae calm': 0.35, 'reggae ghazal': 0.1, 'reggae devotional': 0.1, 'reggae raga': 0.05, 'reggae classical': 0.05,
  'rock folk': 0.5, 'rock jazz': 0.4, 'rock calm': 0.25, 'rock ghazal': 0.1, 'rock devotional': 0.1, 'rock raga': 0.05, 'rock classical': 0.15,
  'folk jazz': 0.5, 'folk calm': 0.65, 'folk ghazal': 0.6, 'folk devotional': 0.5, 'folk raga': 0.4, 'folk classical': 0.35,
  'jazz calm': 0.6, 'jazz ghazal': 0.35, 'jazz devotional': 0.15, 'jazz classical': 0.45,
  'calm ghazal': 0.5, 'calm devotional': 0.5, 'calm raga': 0.55, 'calm classical': 0.7,
  'ghazal devotional': 0.65, 'ghazal raga': 0.75, 'ghazal classical': 0.35, 'devotional raga': 0.7, 'devotional classical': 0.4, 'raga classical': 0.4,
};
export const kinship = (a: Family, b: Family): number => (a === b ? 1 : CLOSE[`${a} ${b}`] ?? CLOSE[`${b} ${a}`] ?? 0.3);

/** Kinds that hold party songs and lullabies alike. The name alone says little there. */
const WIDE: Family[] = ['film', 'pop', 'folk', 'rock', 'punjabi', 'rnb'];

/** How alike two songs sound, 0 to 1. */
export function likeness(a: Vibe, b: Vibe): number {
  const apart = 0.35 * Math.abs(a.energy - b.energy) + 0.25 * Math.abs(a.acoustic - b.acoustic) + 0.25 * Math.abs(a.dance - b.dance) + 0.15 * Math.abs(a.mood - b.mood);
  return Math.max(0, 1 - apart / PAIR.spread);
}

export interface Feeling { kind: Family | null; vibe: Vibe | null }

/** How well the feel of two songs goes together, 0 to 1, or null when too little is known to say. Either half can spoil it, and neither can hide the other. */
export function feel(a: Feeling, b: Feeling): number | null {
  const kin = a.kind && b.kind ? kinship(a.kind, b.kind) : null;
  if (kin !== null && kin <= PAIR.never) return 0;
  const like = a.vibe && b.vibe ? likeness(a.vibe, b.vibe) : null;
  if (like !== null && like < PAIR.alike) return 0;
  if (kin !== null && like !== null) return Math.sqrt(kin * like);
  if (kin !== null) return kin * (WIDE.includes(a.kind!) || WIDE.includes(b.kind!) ? 0.7 : 0.85);
  // Sound alone cannot tell a raga from a ballad, so without a genre there is no answer.
  return null;
}
