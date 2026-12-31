import { LOOKUP } from '@/shared/tuning';
import type { LinkKind, Wanted } from './types';

/** What somebody put into the box: a link to a playlist, or the songs themselves. */
export type Pasted = { kind: 'link'; service: LinkKind; link: string } | { kind: 'songs'; songs: Wanted[]; /** Lines that hold no song. */ skipped: number };

const SPOTIFY_TRACK = /(?:open\.spotify\.com\/(?:intl-\w+\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/;

/** The parts of a link that are needed to read the playlist. Nothing else of it is ever used. */
export function playlistOf(link: string): { service: LinkKind; id: string; country: string } | null {
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtu.be') {
    const id = url.searchParams.get('list') ?? '';
    return { service: 'youtube', id: /^[\w-]{2,64}$/.test(id) ? id.replace(/^VL/, '') : '', country: '' };
  }
  if (host === 'music.apple.com') {
    const [, country = '', id = ''] = /^\/([a-z]{2})\/playlist\/(?:[^/]+\/)?(pl\.[\w-]{4,64})/i.exec(url.pathname) ?? [];
    return { service: 'apple', id, country: country.toLowerCase() };
  }
  if (host === 'open.spotify.com' || host === 'spotify.link') return { service: 'spotify', id: /playlist\/([A-Za-z0-9]{22})/.exec(url.pathname)?.[1] ?? '', country: '' };
  return { service: 'other', id: '', country: '' };
}

const song = (title: string, artist = '', seconds: number | null = null): Wanted => ({ title: title.trim(), artist: artist.trim(), seconds });

/** One table with commas, semicolons or tabs. Quotes may hold any of them. */
export function readTable(text: string, sign: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  const end = (): void => { rows[rows.length - 1]!.push(cell.trim()); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (c === sign) end();
    else if (c === '\n') { end(); rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  end();
  return rows.filter((r) => r.some(Boolean));
}

function seconds(text: string, head: string): number | null {
  const clock = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(text);
  if (clock) return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  const n = Number(text);
  if (!text || !Number.isFinite(n) || n <= 0) return null;
  return /ms|milli/i.test(head) || n > 10_000 ? n / 1000 : n;
}

/** A file written by a playlist exporter. Null when no column is a title. */
function fromTable(text: string): Wanted[] | null {
  const first = text.slice(0, (text.indexOf('\n') + 1 || text.length + 1) - 1);
  const sign = ['\t', ',', ';'].sort((a, b) => first.split(b).length - first.split(a).length)[0]!;
  if (!first.includes(sign)) return null;
  const [head = [], ...rows] = readTable(text, sign);
  const column = (test: RegExp, not = /^$/): number => head.findIndex((h) => test.test(h) && !not.test(h));
  const title = column(/^(track|song)? ?(name|title)$|^(track|song|title)$/i);
  if (title < 0) return null;
  const artist = column(/artist|singer/i, /album|uri|url|id\b|genre/i), length = column(/duration|length|^time$/i), link = column(/spotify|track (uri|url|id)|^(uri|url)$/i);
  return rows.flatMap((r) => {
    const s = song(r[title] ?? '', artist < 0 ? '' : r[artist] ?? '', length < 0 ? null : seconds(r[length] ?? '', head[length]!));
    const at = r[link] ?? '';
    const id = SPOTIFY_TRACK.exec(at)?.[1] ?? (/^[A-Za-z0-9]{22}$/.test(at) ? at : undefined);
    return s.title ? [id ? { ...s, spotify: id } : s] : [];
  });
}

/** "3. Artist - Title  4:05", "Title by Artist" or only a title. Which half is the artist does not matter, both ways are tried. */
export function fromLine(line: string): Wanted | null {
  const id = SPOTIFY_TRACK.exec(line)?.[1];
  if (id) return { ...song(''), spotify: id };
  const time = /\s[([]?((?:\d+:)?\d{1,2}:\d{2})[)\]]?$/.exec(line);
  const text = (time ? line.slice(0, time.index) : line).replace(/^\s*(?:\d{1,3}\s*[.)\]:-]|[-*•])\s+/, '').replaceAll('\t', ' - ').trim();
  if (!/\p{L}|\p{N}/u.test(text) || /^https?:\/\/\S*$/i.test(text)) return null;
  const length = time ? seconds(time[1]!, '') : null;
  const [left, ...rest] = text.split(/\s+[-–—]\s+/);
  if (rest.length > 0) return song(rest.join(' - '), left, length);
  const by = /^(.+?)\s+by\s+(.+)$/i.exec(text);
  return by ? song(by[1]!, by[2], length) : song(text, '', length);
}

export function readPasted(input: string): Pasted {
  const text = input.replace(/^\uFEFF/, '').trim();
  const link = /^\S+$/.test(text) && !SPOTIFY_TRACK.test(text) && /^(https?:\/\/|www\.|music\.|open\.)\S+\.\S+/i.test(text) ? playlistOf(text) : null;
  if (link) return { kind: 'link', service: link.service, link: text };
  // Song links copied in Spotify come one to a line, or with only spaces between them.
  const lines = text.split(/\r?\n/).flatMap((l) => (l.split(/\s+/).filter((w) => SPOTIFY_TRACK.test(w)).length > 1 ? l.split(/\s+/) : [l])).filter((l) => l.trim() !== '');
  const found = fromTable(text);
  const read = found ?? lines.flatMap((l) => fromLine(l) ?? []);
  const seen = new Set<string>();
  const songs = read.filter((s) => { const key = s.spotify ?? `${s.title}|${s.artist}`.toLowerCase(); return !seen.has(key) && Boolean(seen.add(key)); });
  return { kind: 'songs', songs: songs.slice(0, LOOKUP.songs), skipped: found ? 0 : lines.length - read.length };
}

/** Words a video has and a song does not. */
const VIDEO = /\b(official|full|lyrical|lyrics?|music|video|audio|song|visuali[sz]er|hd|hq|4k|8k|uhd|1080p|out now|new|latest|with|teaser|trailer|jukebox)\b/gi;

/** The song behind the title of a video: "Artist - Title (Official Video) | Label" and its relatives. */
export function fromVideo(title: string, channel: string): Wanted {
  const topic = / - Topic$/.test(channel);
  if (topic) return song(title, channel.replace(/ - Topic$/, ''));
  const tidy = (part: string): string => part.replace(/[([{]([^)\]}]*)[)\]}]/g, (all, inner: string) => (inner.replace(VIDEO, '').replace(/[\W_]/g, '') === '' ? ' ' : all)).replace(/\s+/g, ' ').trim();
  // What stands behind a bar is the film, the cast or the label.
  const main = tidy(title.split(/\s*[|｜]\s*/)[0]!.replace(/#\S+/g, ''));
  const parts = main.split(/\s+[-–—]\s+|:\s+/).map((p) => p.trim()).filter((p) => p.replace(VIDEO, '').replace(/[\W_]/g, '') !== '' || /[^\p{ASCII}]/u.test(p));
  if (parts.length > 1) return song(parts.slice(1).join(' - '), parts[0]);
  const alone = (parts[0] ?? main).replace(/\s+(official|full|lyrical|music)?\s*(video|audio|song)\s*$/i, '');
  // The channel of an artist is their name. That of a label says nothing.
  return song(alone, /\b(records?|music|series|label|films?|movies|entertainment|studios?|productions?|vevo|tv|company|india|south|telugu|tamil|marathi|hindi|official)\b/i.test(channel) ? '' : channel);
}
