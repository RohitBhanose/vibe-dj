import { PAIR } from '@/shared/tuning';

/** Lower case, without accents and signs. Letters of every script stay. */
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/['’`.]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

/** Words that make another recording of a song. The app never takes the numbers of one for the other. */
const VERSIONS: [RegExp, string][] = [
  [/\b(re-?mix(ed)?|mix|bootleg|rework|flip|vip|mash-?up)\b/i, 'remix'], [/\blive\b|\bunplugged\b|\bcoke studio\b|\bmtv\b/i, 'live'], [/\bacoustic\b/i, 'acoustic'],
  [/\blo-?fi\b/i, 'lofi'], [/\bslowed\b|\breverb\b/i, 'slowed'], [/\b(sped|speed) up\b|\bnightcore\b/i, 'fast'], [/\bcover\b|\bkaraoke\b|\btribute\b/i, 'cover'],
  [/\binstrumental\b/i, 'instrumental'], [/\breprise\b|\bunwind\b/i, 'reprise'], [/\b(fe)?male version\b|\bduet\b/i, 'voice'], [/\bversion\b|\bdemo\b/i, 'version'],
];
/** Labels that change nothing about the sound. */
const SAME = /\b(album|original|full|film|single|explicit|clean|radio)( (version|mix|edit))\b|\bremaster(ed)?\b/gi;

/** Which version of a song a title names: "remix live", or nothing for the song itself. Only the part after the name counts, because "Live Forever" is not live. */
export function versionOf(title: string): string {
  const extra = [...title.matchAll(/[([{]([^)\]}]*)[)\]}]?/g)].map((m) => m[1]!).concat(title.replace(/[([{][^)\]}]*[)\]}]?/g, ' ').split(/\s[-–—|]\s/).slice(1)).join(' ').replace(SAME, ' ');
  return [...new Set(VERSIONS.flatMap(([test, name]) => (test.test(extra) ? [name] : [])))].sort().join(' ');
}

/** The name alone: without "(From a film)", guests and the version. */
export function baseTitle(title: string): string {
  const short = title.replace(/[([{][^)\]}]*[)\]}]?/g, ' ').split(/\s[-–—|]\s/)[0]!.replace(/\b(feat|ft|featuring)\b.*$/i, ' ');
  return fold(short) || fold(title);
}

const people = (artist: string): string[] => fold(artist.replace(/\b(feat|ft|featuring|with|and|x)\b/gi, ' ')).split(' ').filter((w) => w.length > 1 && !['dj', 'mc', 'the', 'pandit', 'pt', 'ustad'].includes(w));

/** Whether two names of artists share somebody. Services list the singer, the composer or both. */
export function sameArtist(a: string, b: string): boolean {
  if (fold(a) === fold(b)) return true;
  const theirs = new Set(people(b));
  const joined = fold(b).replaceAll(' ', '');
  const mine = people(a);
  return mine.filter((w) => theirs.has(w)).length >= Math.min(2, mine.length, theirs.size) && mine.length > 0 && theirs.size > 0 || (fold(a).length > 2 && joined.includes(fold(a).replaceAll(' ', '')));
}

export interface Named { title: string; artist: string; seconds?: number | null | undefined }

/** Whether two names mean the same song, in whatever recording. Pasted lists often have title and artist the other way round. */
export function sameSong(a: Named, b: Named): boolean {
  const straight = (x: Named, y: Named): boolean => baseTitle(x.title) === baseTitle(y.title) && (x.artist === '' || y.artist === '' || sameArtist(x.artist, y.artist));
  if (straight(a, b)) return true;
  return a.artist !== '' && b.artist !== '' && (straight({ title: a.artist, artist: a.title }, b) || straight(a, { title: b.artist, artist: b.title }));
}

/** Whether somebody wrote the artist where the title belongs, seen from a name that is surely the right way round. */
export const turnedRound = (pasted: Named, right: Named): boolean => baseTitle(pasted.title) !== baseTitle(right.title) && baseTitle(pasted.artist) === baseTitle(right.title) && sameArtist(pasted.title, right.artist);

/** Whether it is also the same recording, as far as names and lengths can tell. */
export function sameRecording(a: Named, b: Named): boolean {
  const version = (x: Named): string => versionOf(x.title) || versionOf(x.artist);
  if (!sameSong(a, b) || version(a) !== version(b)) return false;
  return !a.seconds || !b.seconds || Math.abs(a.seconds - b.seconds) <= PAIR.length;
}

/** The same recording among several, the closest in length first. */
export function pickRecording<T extends Named>(wanted: Named, found: T[]): T | undefined {
  const fit = found.filter((f) => sameRecording(wanted, f));
  const off = (f: T): number => (wanted.seconds && f.seconds ? Math.abs(wanted.seconds - f.seconds) : 0);
  return fit.sort((a, b) => off(a) - off(b))[0];
}
