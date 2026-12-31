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

const SKIP = /^(\.|\$|node_modules$|AppData$)/i;
const DEEP = 6, MOST = 60000;

/** Looks for files that were moved, by their names. The length of the song tells whether it is really the same one. */
export async function findMoved(lost: Track[], folders: string[]): Promise<{ id: string; source: string }[]> {
  const wanted = new Map<string, Track[]>();
  for (const t of lost) { const name = basename(t.source).toLowerCase(); wanted.set(name, [...wanted.get(name) ?? [], t]); }
  const found: { id: string; source: string }[] = [];
  const queue = [...new Set(folders)].map((path) => ({ path, depth: 0 }));
  const been = new Set<string>();
  for (let seen = 0; queue.length > 0 && wanted.size > 0 && seen < MOST;) {
    const { path, depth } = queue.shift()!;
    if (been.has(path.toLowerCase())) continue;
    been.add(path.toLowerCase());
    for (const entry of await readdir(path, { withFileTypes: true }).catch(() => [])) {
      seen++;
      if (entry.isDirectory()) { if (depth < DEEP && !SKIP.test(entry.name)) queue.push({ path: join(path, entry.name), depth: depth + 1 }); continue; }
      const name = entry.name.toLowerCase();
      const songs = wanted.get(name);
      if (!songs || !entry.isFile()) continue;
      const source = join(path, entry.name);
      const length = (await parseFile(source, { duration: true }).catch(() => null))?.format.duration;
      const song = songs.find((t) => length === undefined || t.duration === 0 || Math.abs(length - t.duration) < 2);
      if (!song) continue;
      found.push({ id: song.id, source });
      const rest = songs.filter((t) => t !== song);
      if (rest.length > 0) wanted.set(name, rest); else wanted.delete(name);
    }
  }
  return found;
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
