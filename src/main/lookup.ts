import { camelotOf } from '@/analysis/key';
import { plausible } from '@/pairs/match';
import { baseTitle, pickRecording, sameRecording, sameSong, turnedRound, type Named } from '@/pairs/names';
import { fromVideo, playlistOf } from '@/pairs/source';
import type { Facts, FactsAnswer, Playlist, Sound, Step, Wanted } from '@/pairs/types';
import { LOOKUP } from '@/shared/tuning';

/** Everything the app may ever talk to. Each address below is put together here, never taken from what somebody pasted. */
const HOSTS = ['music.apple.com', 'itunes.apple.com', 'www.googleapis.com', 'api.reccobeats.com', 'musicbrainz.org', 'open.spotify.com'];
/** MusicBrainz turns away programs without any name. This one says nothing about the player. */
const NAME = 'playlist-lookup/1.0';

export interface Memory { fact(key: string): { facts: Pick<Facts, 'genres' | 'sound' | 'title' | 'artist'>; at: number } | null; saveFact(key: string, facts: Facts): void }
type Service = 'genres' | 'codes' | 'sound';
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The service did not answer, or said that it is too busy. Asking for another song may work later. */
class Down extends Error {}

const wait = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const object = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? value as Record<string, unknown> : {});

/** The songs on a public playlist page of Apple Music. */
export function readApplePage(html: string): { name: string; songs: Wanted[]; of: number | null } | null {
  const data = /<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  const plain = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  const parse = (json: string | undefined): unknown => { try { return json ? JSON.parse(json) : null; } catch { return null; } };
  const about = object(parse(plain));
  const of = number(about.numTracks);
  const name = text(about.name);
  const songs: Wanted[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    const o = object(value);
    const kind = object(o.contentDescriptor);
    if (kind.kind === 'song' && text(o.title)) {
      const id = text(object(kind.identifiers).storeAdamID);
      const length = number(o.duration);
      songs.push({ title: text(o.title), artist: text(o.artistName), seconds: length === null ? null : length / 1000, ...(id ? { apple: id } : {}) });
    } else Object.values(o).forEach(walk);
  };
  walk(parse(data));
  // The description for search engines has the songs as well, but without the artists.
  if (songs.length === 0) for (const t of list(about.track)) {
    const [, m = '0', s = '0'] = /PT(?:(\d+)M)?(?:(\d+)S)?/.exec(text(t.duration)) ?? [];
    const id = /\/(\d+)$/.exec(text(t.url))?.[1];
    if (text(t.name)) songs.push({ title: text(t.name), artist: '', seconds: Number(m) * 60 + Number(s) || null, ...(id ? { apple: id } : {}) });
  }
  return songs.length === 0 ? null : { name, songs, of };
}

/** The songs on the page Spotify makes for showing a public playlist on other websites. Null when there are none to read, "hidden" when Spotify does not show the playlist. */
export function readSpotifyPage(html: string): { name: string; songs: Wanted[] } | 'hidden' | null {
  let page: Record<string, unknown>;
  try { page = object(object(object(JSON.parse(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? 'null')).props).pageProps); } catch { return null; }
  if (page.status === 404) return 'hidden';
  const playlist = object(object(object(page.state).data).entity);
  const songs = list(playlist.trackList).flatMap((t): Wanted[] => {
    const id = /^spotify:track:([A-Za-z0-9]{22})$/.exec(text(t.uri))?.[1];
    const length = number(t.duration);
    return id && text(t.title) ? [{ title: text(t.title), artist: text(t.subtitle).replace(/\s+/g, ' ').trim(), seconds: length ? length / 1000 : null, spotify: id }] : [];
  });
  return songs.length === 0 ? null : { name: text(playlist.name), songs };
}

function soundOf(entry: Record<string, unknown>): Sound | null {
  const [bpm, energy, acoustic, dance, mood] = [entry.tempo, entry.energy, entry.acousticness, entry.danceability, entry.valence].map(number);
  if (!bpm || !plausible(bpm) || typeof energy !== 'number' || typeof acoustic !== 'number' || typeof dance !== 'number' || typeof mood !== 'number') return null;
  const note = number(entry.key), mode = number(entry.mode);
  return { bpm, key: note !== null && note >= 0 && note < 12 && mode !== null ? camelotOf(note, mode === 1) : null, vibe: { energy, acoustic, dance, mood, instrumental: number(entry.instrumentalness) ?? 0 } };
}

const spotifyId = (entry: Record<string, unknown>): string => /track\/([A-Za-z0-9]{22})/.exec(text(entry.href))?.[1] ?? '';

/**
 * Reads playlists and asks what is known about songs. It sends the number of the playlist or the names of the songs and nothing else:
 * no account, no name of the app, nothing about the player or their files. It only runs when the player presses the button.
 */
export class Lookup {
  /** When Apple was asked, to stay under its limit. */
  private readonly asked: number[] = [];
  private failures = { genres: 0, codes: 0, sound: 0 };
  private codesAt = 0;

  constructor(private readonly memory: Memory, private readonly country: () => string, private readonly fetch: Fetch = (url, init) => globalThis.fetch(url, init), private readonly pause = wait) {}

  private async get(url: string): Promise<Response> {
    if (!HOSTS.includes(new URL(url).hostname)) throw new Error('That address is not allowed.');
    try { return await this.fetch(url, { signal: AbortSignal.timeout(LOOKUP.timeoutMs), credentials: 'omit', referrerPolicy: 'no-referrer', ...(url.startsWith('https://musicbrainz.org/') ? { headers: { 'User-Agent': NAME } } : {}) }); } catch { throw new Down(); }
  }

  private async json(url: string): Promise<Record<string, unknown>> {
    const answer = await this.get(url);
    if (!answer.ok) throw new Down();
    try { return object(await answer.json()); } catch { throw new Down(); }
  }

  // ---- playlists

  async playlist(link: string, youtubeKey: string): Promise<Playlist> {
    const found = playlistOf(link.trim());
    try {
      if (found?.service === 'apple') return found.id ? await this.apple(found.country, found.id) : { error: 'That link does not lead to a playlist. In Apple Music, open the playlist and choose Share, Copy Link.' };
      if (found?.service === 'youtube') return found.id ? await this.youtube(found.id, youtubeKey) : { error: 'That link has no playlist in it. Open the playlist itself and copy the link from there.' };
      if (found?.service === 'spotify') return found.id ? await this.spotify(found.id) : { error: 'That link does not lead to a playlist. In Spotify, open the playlist and choose Share, Copy link to playlist.' };
    } catch (error) {
      if (error instanceof Down) return { error: 'The playlist could not be reached. Check your internet connection and try again.' };
      throw error;
    }
    return { error: 'Links from this service cannot be read. Paste the songs instead, one to a line.' };
  }

  private async apple(country: string, id: string): Promise<Playlist> {
    const answer = await this.get(`https://music.apple.com/${country}/playlist/${id}`);
    if (answer.status === 404) return { error: 'Apple Music does not know this playlist. It has to be shared: open it and choose Share, Copy Link.' };
    if (!answer.ok) throw new Down();
    const read = readApplePage(await answer.text());
    if (!read) return { error: 'The songs of this playlist could not be read. Paste them instead, one to a line.' };
    return { name: read.name || 'Apple Music playlist', songs: read.songs.slice(0, LOOKUP.songs), of: read.of !== null && read.of > Math.min(read.songs.length, LOOKUP.songs) ? read.of : read.songs.length > LOOKUP.songs ? read.songs.length : null };
  }

  private async spotify(id: string): Promise<Playlist> {
    const answer = await this.get(`https://open.spotify.com/embed/playlist/${id}`);
    if (!answer.ok && answer.status !== 404) throw new Down();
    const read = answer.ok ? readSpotifyPage(await answer.text()) : 'hidden';
    if (read === 'hidden') return { error: 'Spotify does not show this playlist. In Spotify, open its menu, choose Make public, and try again.' };
    if (!read) return { error: 'The songs of this playlist could not be read. In the Spotify app for Windows, click one of its songs, press Ctrl+A and then Ctrl+C, and paste here.' };
    return { name: read.name || 'Spotify playlist', songs: read.songs.slice(0, LOOKUP.songs), of: null, ...(read.songs.length >= LOOKUP.spotify ? { full: true } : {}) };
  }

  private async youtube(id: string, key: string): Promise<Playlist> {
    if (!key) return { error: 'YouTube needs a key first.' };
    if (/^(RD|UL)/.test(id)) return { error: 'YouTube makes this mix anew for every listener, so it cannot be read. Use a playlist somebody saved.' };
    if (/^(LL|LM|WL)$/.test(id)) return { error: 'Liked songs and Watch later are private. Put the songs into a playlist and set it to Unlisted.' };
    const ask = async (what: string, more: Record<string, string>): Promise<Record<string, unknown> | string> => {
      const answer = await this.get(`https://www.googleapis.com/youtube/v3/${what}?${new URLSearchParams({ part: 'snippet', ...more, key })}`);
      if (answer.ok) return object(await answer.json());
      const reason = JSON.stringify(await answer.json().catch(() => ''));
      if (/API_KEY_INVALID|keyInvalid|API key not valid/.test(reason)) return 'YouTube does not accept this key. Copy it once more from the Google page.';
      if (/quota|rateLimit/i.test(reason)) return 'The free requests of your YouTube key are used up for today. Try again tomorrow, or paste the songs.';
      if (/SERVICE_DISABLED|accessNotConfigured/.test(reason)) return 'This key is not switched on for YouTube yet. On the Google page, enable "YouTube Data API v3" and wait a minute.';
      if (answer.status === 404 || answer.status === 403) return 'YouTube does not show this playlist. Set it to Public or Unlisted and try again.';
      throw new Down();
    };
    const songs: Wanted[] = [];
    let total: number | null = null;
    for (let page = ''; songs.length < LOOKUP.songs;) {
      const answer = await ask('playlistItems', { playlistId: id, maxResults: '50', ...(page ? { pageToken: page } : {}) });
      if (typeof answer === 'string') return { error: answer };
      total ??= number(object(answer.pageInfo).totalResults);
      for (const item of list(answer.items)) {
        const about = object(item.snippet);
        // Videos that were taken down have no channel any more.
        if (text(about.title) && text(about.videoOwnerChannelTitle)) songs.push(fromVideo(text(about.title), text(about.videoOwnerChannelTitle)));
      }
      page = text(answer.nextPageToken);
      if (!page) break;
    }
    if (songs.length === 0) return { error: 'This playlist has no songs that can be read.' };
    const head = await ask('playlists', { id });
    const name = typeof head === 'string' ? '' : text(object(list(head.items)[0]?.snippet).title);
    return { name: name || 'YouTube playlist', songs: songs.slice(0, LOOKUP.songs), of: total !== null && total > LOOKUP.songs ? total : null };
  }

  // ---- facts about songs

  /** A new search by the player: services that did not answer before get another chance. */
  restart(): void { this.failures = { genres: 0, codes: 0, sound: 0 }; }

  async facts(songs: Wanted[], step: Step): Promise<FactsAnswer> {
    const facts = songs.map((s): Facts => this.known(s));
    if (step === 'names') await this.names(songs, facts);
    else if (step === 'genres') await this.genres(songs, facts);
    else if (step === 'sound') await this.sounds(songs, facts);
    else await this.search(songs, facts);
    songs.forEach((s, i) => {
      // Two steps can be under way for one song, so each adds to what the other has kept meanwhile.
      const now = Object.fromEntries(Object.entries(facts[i]!).filter(([, v]) => v !== undefined));
      if (Object.keys(now).length > 0) this.memory.saveFact(this.keyOf(s), { ...this.memory.fact(this.keyOf(s))?.facts, ...now });
    });
    return { facts, down: (['genres', 'sound'] as const).filter((s) => this.failures[s] >= LOOKUP.giveUp) };
  }

  /** The same for both orders of title and artist, because pasted lists have both. */
  private keyOf(s: Wanted): string { return s.spotify ? `spotify ${s.spotify}` : s.apple ? `apple ${s.apple}` : [s.title, s.artist].map((n) => n.toLowerCase().trim()).sort().join('|'); }

  /** What was found before. "Nobody knows it" is only believed for a while. */
  private known(s: Wanted): Facts {
    const found = this.memory.fact(this.keyOf(s));
    if (!found) return {};
    const old = Date.now() - found.at > LOOKUP.retryDays * 86_400_000;
    const { genres, sound, title, artist } = found.facts;
    return { title, artist, genres: genres === null && old ? undefined : genres, sound: sound === null && old ? undefined : sound };
  }

  /** Runs one question, and counts how often a service stays silent. After a few times it is left alone. */
  private async ask(service: Service, question: () => Promise<void>): Promise<void> {
    if (this.failures[service] >= LOOKUP.giveUp) return;
    try { await question(); this.failures[service] = 0; } catch (error) {
      if (!(error instanceof Down)) throw error;
      this.failures[service]++;
    }
  }

  /** The songs behind Spotify links. ReccoBeats knows them by the same numbers, so Spotify is not asked about songs. */
  private async names(songs: Wanted[], facts: Facts[]): Promise<void> {
    const open = songs.flatMap((s, i) => (s.spotify && (facts[i]!.sound === undefined || (!s.title && !facts[i]!.title)) ? [i] : []));
    if (open.length === 0) return;
    const ids = open.map((i) => songs[i]!.spotify!).join(',');
    await this.ask('sound', async () => {
      const [names, sounds] = await Promise.all([this.json(`https://api.reccobeats.com/v1/track?ids=${ids}`), this.json(`https://api.reccobeats.com/v1/audio-features?ids=${ids}`)]);
      for (const i of open) {
        const mine = (e: Record<string, unknown>): boolean => spotifyId(e) === songs[i]!.spotify;
        const about = list(names.content).find(mine), sound = list(sounds.content).find(mine);
        if (about) { facts[i]!.title = text(about.trackTitle); facts[i]!.artist = list(about.artists).map((a) => text(a.name)).join(', '); }
        if (sound) facts[i]!.sound = soundOf(sound);
      }
    });
  }

  private async turn(): Promise<void> {
    const minute = LOOKUP.searches * LOOKUP.searchEveryMs;
    while (this.asked.length > 0 && Date.now() - this.asked[0]! > minute) this.asked.shift();
    const last = this.asked.at(-1) ?? 0;
    this.asked.push(this.asked.length < LOOKUP.searches ? Date.now() : Math.max(Date.now(), last + LOOKUP.searchEveryMs));
    const due = this.asked.at(-1)! - Date.now();
    if (due > 0) await this.pause(due);
  }

  private async genres(songs: Wanted[], facts: Facts[]): Promise<void> {
    const country = /^[a-z]{2}$/i.test(this.country()) ? this.country().toLowerCase() : 'us';
    const open = songs.flatMap((s, i) => (s.title && ((facts[i]!.genres === undefined && !s.tagged) || (!s.artist && !facts[i]!.artist)) ? [i] : []));
    // Songs of an Apple Music playlist come with their numbers, so one question is enough for all of them.
    const numbered = open.filter((i) => /^\d+$/.test(songs[i]!.apple ?? ''));
    if (numbered.length > 0) await this.ask('genres', async () => {
      await this.turn();
      const answer = await this.json(`https://itunes.apple.com/lookup?${new URLSearchParams({ id: numbered.map((i) => songs[i]!.apple!).join(','), country })}`);
      for (const i of numbered) {
        const hit = list(answer.results).find((r) => String(r.trackId) === songs[i]!.apple);
        if (!hit) continue;
        if (text(hit.primaryGenreName)) facts[i]!.genres = [text(hit.primaryGenreName)];
        if (!songs[i]!.artist) facts[i]!.artist = text(hit.artistName);
      }
    });
    for (const i of open.filter((n) => facts[n]!.genres === undefined)) {
      const s = songs[i]!;
      await this.ask('genres', async () => {
        await this.turn();
        const answer = await this.json(`https://itunes.apple.com/search?${new URLSearchParams({ term: `${s.title} ${s.artist}`.trim(), entity: 'song', limit: '10', country })}`);
        // Every version of a song is the same kind of music.
        const hits = list(answer.results).filter((r) => sameSong(s, { title: text(r.trackName), artist: text(r.artistName) }));
        // A title alone means the best known song of that name.
        const one = s.artist ? hits : hits.filter((r) => text(r.artistName) === text(hits[0]!.artistName));
        if (!s.artist && one[0]) facts[i]!.artist = text(one[0].artistName);
        if (s.artist && one[0] && !one.some((r) => !turnedRound(s, { title: text(r.trackName), artist: text(r.artistName) }))) Object.assign(facts[i]!, { title: s.artist, artist: s.title });
        const genres = one.map((r) => text(r.primaryGenreName)).filter(Boolean);
        facts[i]!.genres = genres.length > 0 ? genres : null;
      });
    }
  }

  /** Tempo, key and mood of many songs at once, by the codes that every recording has. A song without a code stays open. */
  private async sounds(songs: Wanted[], facts: Facts[]): Promise<void> {
    const open = songs.flatMap((s, i) => (facts[i]!.sound === undefined && s.title && s.artist ? [i] : []));
    const codes = new Map<number, string[]>();
    for (let at = 0; at < open.length; at += LOOKUP.codes) {
      const part = open.slice(at, at + LOOKUP.codes);
      await this.ask('codes', async () => {
        const recordings = await this.recordings(part.map((i) => songs[i]!));
        for (const i of part) {
          const found = [...new Set(recordings.filter((r) => sameRecording(songs[i]!, r)).flatMap((r) => r.codes))].slice(0, 3);
          if (found.length > 0) codes.set(i, found);
        }
      });
    }
    const all = [...new Set([...codes.values()].flat())];
    for (let at = 0; at < all.length; at += 40) {
      await this.ask('sound', async () => {
        const answer = list((await this.json(`https://api.reccobeats.com/v1/audio-features?ids=${all.slice(at, at + 40).join(',')}`)).content);
        for (const [i, mine] of codes) {
          const heard = answer.filter((e) => mine.includes(text(e.isrc))).flatMap((e) => soundOf(e) ?? []);
          // Several releases of one recording: the tempo that most of them agree on.
          const agree = (x: Sound): number => heard.filter((y) => Math.abs(y.bpm - x.bpm) < 1).length;
          const best = heard.sort((x, y) => agree(y) - agree(x))[0];
          if (best) facts[i]!.sound ??= best;
        }
      });
    }
  }

  private async recordings(songs: Wanted[]): Promise<(Named & { codes: string[] })[]> {
    const plain = (words: string): string => words.replace(/[^\p{L}\p{M}\p{N}']+/gu, ' ').trim();
    const one = (title: string, artist: string): string => `(recording:"${plain(baseTitle(title))}" AND artist:(${plain(artist).split(' ').slice(0, 6).map((w) => w.toLowerCase()).join(' ')}))`;
    // Only a service is sure which half is the title.
    const query = songs.flatMap((s) => (s.apple || s.spotify ? [one(s.title, s.artist)] : [one(s.title, s.artist), one(s.artist, s.title)])).join(' OR ');
    for (let tried = 1; ; tried++) {
      const due = this.codesAt + LOOKUP.codesEveryMs * Math.min(tried, 3) - Date.now();
      this.codesAt = Math.max(Date.now(), this.codesAt + LOOKUP.codesEveryMs);
      if (due > 0) await this.pause(due);
      const answer = await this.get(`https://musicbrainz.org/ws/2/recording?${new URLSearchParams({ query, fmt: 'json', limit: '100' })}`);
      if (answer.ok) {
        return list(object(await answer.json().catch(() => null)).recordings).map((r) => ({
          title: `${text(r.title)}${text(r.disambiguation) ? ` (${text(r.disambiguation)})` : ''}`, artist: list(r['artist-credit']).map((a) => text(a.name)).join(', '),
          seconds: (number(r.length) ?? 0) / 1000 || null, codes: (Array.isArray(r.isrcs) ? r.isrcs : []).filter((c): c is string => typeof c === 'string' && /^[A-Z0-9]{12}$/.test(c)),
        }));
      }
      if (tried >= LOOKUP.tries) throw new Down();
    }
  }

  /** The songs that are left, one by one by their names. Two at a time, because the service is small and free. */
  private async search(songs: Wanted[], facts: Facts[]): Promise<void> {
    const next = songs.flatMap((s, i) => (facts[i]!.sound === undefined && s.title && s.artist ? [i] : []));
    const one = async (): Promise<void> => {
      for (let i = next.shift(); i !== undefined; i = next.shift()) {
        const at = i, s = songs[at]!;
        await this.ask('sound', async () => { facts[at]!.sound = await this.sound(s); });
      }
    };
    await Promise.all([one(), one()]);
  }

  private async sound(s: Wanted): Promise<Sound | null> {
    const find = async (words: string): Promise<(Named & { id: string })[]> => list((await this.json(`https://api.reccobeats.com/v1/track/search?${new URLSearchParams({ searchText: words, size: '25' })}`)).content)
      .map((e) => ({ id: text(e.id), title: text(e.trackTitle), artist: list(e.artists).map((a) => text(a.name)).join(', '), seconds: (number(e.durationMs) ?? 0) / 1000 || null }));
    const plain = (title: string): string => title.replace(/[([{][^)\]}]*[)\]}]?/g, ' ').trim() || title;
    const hit = pickRecording(s, await find(plain(s.title))) ?? (s.apple || s.spotify ? undefined : pickRecording(s, await find(plain(s.artist))));
    if (!hit?.id) return null;
    const answer = await this.json(`https://api.reccobeats.com/v1/audio-features?ids=${encodeURIComponent(hit.id)}`);
    const entry = list(answer.content)[0];
    return entry ? soundOf(entry) : null;
  }
}
