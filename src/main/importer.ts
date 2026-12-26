import { randomUUID } from 'node:crypto';
import { open, readdir, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { parseFile } from 'music-metadata';
import type { ImportResult } from '@/shared/model';
import type { Track } from '@/shared/types';
import type { Store } from './store';

export const AUDIO_TYPES = ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg'];
const LOCKED = ['m4p', 'aax', 'aa', 'wma', 'spotify', 'ncm', 'mqa'];

export const isAudio = (path: string): boolean => AUDIO_TYPES.includes(extname(path).slice(1).toLowerCase());

export async function audioFilesIn(folder: string): Promise<string[]> {
  const found = await readdir(folder, { recursive: true, withFileTypes: true });
  return found.filter((f) => f.isFile() && isAudio(f.name)).map((f) => join(f.parentPath, f.name)).sort();
}

export const emptyTrack = (id: string, source: string, title: string, artist: string, genre: string, duration: number): Track => ({
  id, source, title, artist, genre, duration, analysis: null, gridChecked: false, cue: null,
  hotCues: Array.from({ length: 8 }, () => null), savedLoops: Array.from({ length: 8 }, () => null),
  energy: null, tags: [], hasCover: false, missing: false, addedAt: Date.now(),
});

/** "Artist - Title.mp3" when the tags are empty. */
export function namesFromFile(path: string): { title: string; artist: string } {
  const name = basename(path, extname(path)).replaceAll('_', ' ').replace(/^\d{1,3}[\s.\-)]+(?=\D)/, '').trim();
  const [artist, ...rest] = name.split(' - ');
  return rest.length > 0 ? { artist: artist!.trim(), title: rest.join(' - ').trim() } : { artist: '', title: name };
}

/** The first bytes tell whether a file is what its name says. */
async function looksEmpty(path: string): Promise<boolean> {
  const file = await open(path, 'r');
  try {
    const { bytesRead, buffer } = await file.read(Buffer.alloc(4096), 0, 4096, 0);
    return bytesRead < 64 || buffer.subarray(0, bytesRead).every((b) => b === 0);
  } finally { await file.close(); }
}

/** Read tags and add the file to the library. Whether the sound itself can be decoded is checked in the page afterwards. */
export async function importFile(store: Store, path: string): Promise<ImportResult> {
  const name = basename(path);
  const type = extname(path).slice(1).toLowerCase();
  const fail = (error: string): ImportResult => ({ path, track: null, error });
  if (LOCKED.includes(type)) return fail(`${name} is a locked download from a store or streaming app. Those files only open in their own app, so it cannot be loaded.`);
  if (!isAudio(path)) return fail(`${name} is not a type of music file this app can play. Use MP3, WAV, FLAC, M4A, AAC or OGG.`);
  const known = store.trackBySource(path);
  if (known) return { path, track: known, error: null };
  try {
    if ((await stat(path)).size === 0 || await looksEmpty(path)) return fail(`${name} is empty or damaged. Copy it again from where you got it.`);
  } catch { return fail(`${name} could not be opened. It may have been moved, or another program is using it.`); }
  const guess = namesFromFile(path);
  const id = randomUUID();
  let track = emptyTrack(id, path, guess.title, guess.artist, '', 0);
  try {
    const { common, format } = await parseFile(path, { duration: false });
    track = { ...track, title: common.title?.trim() || guess.title, artist: common.artist?.trim() || guess.artist, genre: common.genres?.[0]?.trim() ?? '', duration: format.duration ?? 0, hasCover: Boolean(common.picture?.[0]) };
    store.saveTracks([track]);
    const picture = common.picture?.[0];
    if (picture) store.saveCover(id, picture.format, picture.data);
  } catch {
    // Unreadable tags do not matter while the sound itself can be decoded.
    store.saveTracks([track]);
  }
  return { path, track, error: null };
}
