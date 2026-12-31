import { describe, expect, test } from 'vitest';
import { Lookup, readApplePage, readSpotifyPage, type Memory } from '@/main/lookup';
import type { Facts, Wanted } from '@/pairs/types';
import { LOOKUP } from '@/shared/tuning';

const memory = (): Memory & { rows: Map<string, { facts: Facts; at: number }> } => { const rows = new Map<string, { facts: Facts; at: number }>(); return { rows, fact: (k) => rows.get(k) ?? null, saveFact: (k, facts) => { rows.set(k, { facts: structuredClone(facts), at: Date.now() }); } }; };
const answer = (body: unknown, status = 200): Response => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const FEATURES = { tempo: 150.01, key: 1, mode: 0, energy: 0.62, acousticness: 0.001, danceability: 0.9, valence: 0.42, instrumentalness: 0 };
const HUMBLE = '7KXjTSCq5nL1LoYtL7XAwS';
const track = (id: string, trackTitle: string, artist: string, ms: number, spotify = HUMBLE): object => ({ id, trackTitle, artists: [{ name: artist }], durationMs: ms, href: `https://open.spotify.com/track/${spotify}` });
const wanted = (title: string, artist: string, more: Partial<Wanted> = {}): Wanted => ({ title, artist, seconds: null, ...more });

function service(reply: (url: URL) => Response | Promise<Response>): { lookup: Lookup; asked: URL[]; inits: RequestInit[]; kept: ReturnType<typeof memory>; waited: number[] } {
  const asked: URL[] = [], inits: RequestInit[] = [], waited: number[] = [], kept = memory();
  const lookup = new Lookup(kept, () => 'IN', async (url, init) => { asked.push(new URL(url)); inits.push(init); return reply(new URL(url)); }, async (ms) => { waited.push(ms); });
  return { lookup, asked, inits, kept, waited };
}
/** Every step the page takes, one after the other. */
async function everything(lookup: Lookup, songs: Wanted[]): Promise<{ facts: Facts[]; down: string[] }> {
  await lookup.facts(songs, 'names');
  const now = songs.map((s): Wanted => ({ ...s }));
  (await lookup.facts(songs, 'names')).facts.forEach((f, i) => { now[i]!.title ||= f.title ?? ''; now[i]!.artist ||= f.artist ?? ''; });
  await lookup.facts(now, 'genres');
  await lookup.facts(now, 'sound');
  return lookup.facts(now, 'search');
}
const recording = (title: string, artist: string, length: number, isrcs: string[], disambiguation = ''): object => ({ title, length, isrcs, disambiguation, 'artist-credit': [{ name: artist }] });
const usual = (url: URL): Response => {
  if (url.hostname === 'musicbrainz.org') return answer({ recordings: [] });
  if (url.hostname === 'itunes.apple.com') return answer({ results: [{ trackName: 'HUMBLE.', artistName: 'Kendrick Lamar', primaryGenreName: 'Hip-Hop/Rap', trackId: 5 }, { trackName: 'Humble', artistName: 'Somebody', primaryGenreName: 'Classical', trackId: 6 }] });
  if (url.pathname.endsWith('/track/search')) return answer({ content: [track('wrong', 'HUMBLE. (Skrillex Remix)', 'Kendrick Lamar', 177000), track('right', 'HUMBLE.', 'Kendrick Lamar', 177000)] });
  if (url.pathname.endsWith('/track')) return answer({ content: [track('right', 'HUMBLE.', 'Kendrick Lamar', 177000)] });
  return answer({ content: [{ ...FEATURES, id: 'right', href: `https://open.spotify.com/track/${HUMBLE}` }] });
};

describe('facts about songs', () => {
  test('genre, tempo, key and mood come from the right recording, and nobody is asked twice', async () => {
    const { lookup, asked, kept } = service(usual);
    const { facts, down } = await everything(lookup, [wanted('HUMBLE.', 'Kendrick Lamar')]);
    expect(down).toEqual([]);
    expect(facts[0]).toMatchObject({ genres: ['Hip-Hop/Rap'], sound: { bpm: 150.01, key: '12A', vibe: { energy: 0.62, dance: 0.9 } } });
    expect(asked.some((u) => u.searchParams.get('ids') === 'right')).toBe(true);
    const before = asked.length;
    expect((await everything(lookup, [wanted('HUMBLE.', 'Kendrick Lamar')])).facts[0]).toEqual(facts[0]);
    expect(asked).toHaveLength(before);
    expect(kept.rows.size).toBe(1);
  });
  test('only the names of the songs go out: no cookies, no referrer, no name of the app, and only to the known addresses', async () => {
    const { lookup, asked, inits } = service(usual);
    await everything(lookup, [wanted('HUMBLE.', 'Kendrick Lamar', { seconds: 177 }), wanted('', '', { spotify: HUMBLE })]);
    for (const url of asked) {
      expect(['itunes.apple.com', 'api.reccobeats.com', 'musicbrainz.org']).toContain(url.hostname);
      expect(url.protocol).toBe('https:');
      for (const [name, value] of url.searchParams) expect([name, value]).toEqual([expect.stringMatching(/^(term|entity|limit|country|searchText|size|ids|id|query|fmt)$/), expect.stringMatching(/^(HUMBLE\.( Kendrick Lamar)?|Kendrick Lamar|song|10|25|100|json|in|right|7KXjTSCq5nL1LoYtL7XAwS|\(recording:"humble" AND artist:\(kendrick lamar\)\)( OR \(recording:"kendrick lamar" AND artist:\(humble\)\))?)$/)]);
    }
    inits.forEach((init, i) => {
      expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
      expect(init.body).toBeUndefined();
      // MusicBrainz wants a name. It is the same for everybody.
      expect(init.headers).toEqual(asked[i]!.hostname === 'musicbrainz.org' ? { 'User-Agent': 'playlist-lookup/1.0' } : undefined);
    });
  });
  test('a remix gets no numbers from the song it was made of', async () => {
    const { lookup } = service((url) => (url.pathname.endsWith('/track/search') ? answer({ content: [track('right', 'HUMBLE.', 'Kendrick Lamar', 177000)] }) : usual(url)));
    const { facts } = await everything(lookup, [wanted('HUMBLE. (Club Remix)', 'Kendrick Lamar')]);
    expect(facts[0]).toMatchObject({ genres: ['Hip-Hop/Rap'], sound: null });
  });
  test('songs copied in Spotify get their names without asking Spotify', async () => {
    const { lookup, asked } = service(usual);
    const { facts } = await everything(lookup, [wanted('', '', { spotify: HUMBLE })]);
    expect(facts[0]).toMatchObject({ title: 'HUMBLE.', artist: 'Kendrick Lamar', genres: ['Hip-Hop/Rap'], sound: { bpm: 150.01 } });
    expect(asked.some((u) => u.hostname.includes('spotify'))).toBe(false);
  });
  test('a service that is down is left alone, the other one goes on, and nothing false is remembered', async () => {
    const { lookup, asked, kept } = service((url) => { if (url.hostname === 'api.reccobeats.com') throw new Error('timeout'); return answer({ results: [], recordings: [] }); });
    const songs = Array.from({ length: 20 }, (_, i) => wanted(`Song ${i}`, 'Somebody'));
    const { facts, down } = await everything(lookup, songs);
    expect(down).toEqual(['sound']);
    expect(asked.filter((u) => u.hostname === 'api.reccobeats.com').length).toBeLessThanOrEqual(LOOKUP.giveUp + 1);
    expect(facts.every((f) => f.sound === undefined && f.genres === null)).toBe(true);
    expect([...kept.rows.values()].every((r) => !('sound' in r.facts) || r.facts.sound === undefined)).toBe(true);
    lookup.restart();
    expect((await lookup.facts([], 'sound')).down).toEqual([]);
  });
  test('many songs are asked for at once by the codes of their recordings, never those of a remix', async () => {
    const { lookup, asked } = service((url) => {
      if (url.hostname === 'musicbrainz.org') return answer({ recordings: [recording('Kesariya', 'Pritam', 268000, ['INS172203702', 'INS172203703'], ''), recording('Kesariya', 'Arijit Singh', 268000, ['INREMIX00001'], 'dance remix'), recording('HUMBLE.', 'Kendrick Lamar', 177000, ['USUM71703085'])] });
      return answer({ content: [{ ...FEATURES, isrc: 'INS172203702', tempo: 47 }, { ...FEATURES, isrc: 'INS172203703', tempo: 94 }, { ...FEATURES, isrc: 'INS172203703', tempo: 94.1 }, { ...FEATURES, isrc: 'USUM71703085' }] });
    });
    const { facts } = await lookup.facts([wanted('Kesariya (From "Brahmastra")', 'Pritam & Arijit Singh', { seconds: 268 }), wanted('HUMBLE.', 'Kendrick Lamar'), wanted('Nobody knows this', 'Somebody')], 'sound');
    expect(facts.map((f) => f.sound && Math.round(f.sound.bpm))).toEqual([94, 150, undefined]);
    expect(asked).toHaveLength(2);
    expect(asked[1]!.searchParams.get('ids')).toBe('INS172203702,INS172203703,USUM71703085');
  });
  test('MusicBrainz is asked again when it is busy, and with a pause', async () => {
    let busy = 2;
    const { lookup, asked, waited } = service((url) => (url.hostname === 'musicbrainz.org' && busy-- > 0 ? answer('', 503) : url.hostname === 'musicbrainz.org' ? answer({ recordings: [recording('HUMBLE.', 'Kendrick Lamar', 177000, ['USUM71703085'])] }) : answer({ content: [{ ...FEATURES, isrc: 'USUM71703085' }] })));
    expect((await lookup.facts([wanted('HUMBLE.', 'Kendrick Lamar')], 'sound')).facts[0]!.sound!.bpm).toBe(150.01);
    expect(asked.filter((u) => u.hostname === 'musicbrainz.org')).toHaveLength(3);
    expect(Math.min(...waited)).toBeGreaterThan(LOOKUP.codesEveryMs * 0.9);
  });
  test('"Title - Artist" works as well as "Artist - Title", on every way to the numbers', async () => {
    const byCode = service((url) => (url.hostname === 'musicbrainz.org' ? answer({ recordings: [recording('HUMBLE.', 'Kendrick Lamar', 177000, ['USUM71703085'])] }) : url.pathname.endsWith('/audio-features') ? answer({ content: [{ ...FEATURES, isrc: 'USUM71703085' }] }) : usual(url)));
    for (const { lookup } of [byCode, service(usual)]) {
      const turned = [wanted('Kendrick Lamar', 'HUMBLE.')];
      expect((await lookup.facts(turned, 'genres')).facts[0]).toMatchObject({ title: 'HUMBLE.', artist: 'Kendrick Lamar', genres: ['Hip-Hop/Rap'] });
      await lookup.facts(turned, 'sound');
      expect((await lookup.facts(turned, 'search')).facts[0]!.sound!.bpm).toBe(150.01);
    }
    expect((await service(usual).lookup.facts([wanted('HUMBLE.', 'Kendrick Lamar')], 'genres')).facts[0]!.title).toBeUndefined();
  });
  test('a title without an artist gets the best known one', async () => {
    const { lookup } = service(usual);
    expect((await lookup.facts([wanted('Humble', '')], 'genres')).facts[0]).toMatchObject({ artist: 'Kendrick Lamar', genres: ['Hip-Hop/Rap'] });
  });
  test('Apple is never asked more often than it allows', async () => {
    const { lookup, waited } = service((url) => (url.hostname === 'itunes.apple.com' ? answer({ results: [] }) : answer({ content: [] })));
    await lookup.facts(Array.from({ length: LOOKUP.searches + 3 }, (_, i) => wanted(`Song ${i}`, 'Somebody')), 'genres');
    expect(waited).toHaveLength(3);
    expect(Math.max(...waited)).toBeGreaterThan(LOOKUP.searchEveryMs * 2.5);
  });
});

describe('playlists', () => {
  const page = (songs: object[]): string => `<script id=schema:music-playlist type="application/ld+json">${JSON.stringify({ name: 'Late night', numTracks: 150, track: [{ name: 'Ashke', duration: 'PT3M37S', url: 'https://music.apple.com/in/song/ashke/6814002647' }] })}</script>
    <script type="application/json" id="serialized-server-data">${JSON.stringify({ data: [{ data: { sections: [{ items: songs }] } }] })}</script>`;
  const ashke = { title: 'Ashke', artistName: 'Karan Aujla', duration: 217625, contentDescriptor: { kind: 'song', identifiers: { storeAdamID: '6814002647' } } };

  test('Apple Music: names, artists, lengths and numbers, and one question for all genres', async () => {
    const { lookup, asked } = service((url) => (url.hostname === 'music.apple.com' ? answer(page([ashke])) : url.pathname === '/lookup' ? answer({ results: [{ trackId: 6814002647, primaryGenreName: 'Punjabi' }] }) : answer({ content: [] })));
    const list = await lookup.playlist('https://music.apple.com/in/playlist/late-night/pl.u-abc123?itsct=who', '');
    expect(list).toEqual({ name: 'Late night', of: 150, songs: [{ title: 'Ashke', artist: 'Karan Aujla', seconds: 217.625, apple: '6814002647' }] });
    expect(asked[0]!.href).toBe('https://music.apple.com/in/playlist/pl.u-abc123');
    expect((await lookup.facts('songs' in list ? list.songs : [], 'genres')).facts[0]!.genres).toEqual(['Punjabi']);
    expect(asked.filter((u) => u.hostname === 'itunes.apple.com')).toHaveLength(1);
  });
  test('Apple Music without its inner data still gives the titles', () => {
    expect(readApplePage(page([]))).toEqual({ name: 'Late night', of: 150, songs: [{ title: 'Ashke', artist: '', seconds: 217, apple: '6814002647' }] });
    expect(readApplePage('<html>nothing</html>')).toBeNull();
  });
  const embed = (props: object): string => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: props } })}</script></html>`;
  const shown = (trackList: object[]): string => embed({ state: { data: { entity: { type: 'playlist', name: 'Hot Hits Hindi', trackList } } } });
  const spot = (title: string, subtitle: string, uri = `spotify:track:${HUMBLE}`): object => ({ uri, title, subtitle, duration: 315000, entityType: 'track' });
  const LINK = 'https://open.spotify.com/playlist/37i9dQZF1DX0XUfTFmNBRM?si=who-shared-it';
  test('Spotify: names, artists, lengths and numbers of the songs, without podcasts, and only the number of the playlist is sent', async () => {
    const { lookup, asked, inits } = service(() => answer(shown([spot('Tu Mil Jaaye (From "KING")', 'Sachin-Jigar,\u00a0Ed Sheeran'), spot('A talk', 'Somebody', 'spotify:episode:7KXjTSCq5nL1LoYtL7XAwS')])));
    expect(await lookup.playlist(LINK, 'my-key')).toEqual({ name: 'Hot Hits Hindi', of: null, songs: [{ title: 'Tu Mil Jaaye (From "KING")', artist: 'Sachin-Jigar, Ed Sheeran', seconds: 315, spotify: HUMBLE }] });
    expect(asked.map((u) => u.href)).toEqual(['https://open.spotify.com/embed/playlist/37i9dQZF1DX0XUfTFmNBRM']);
    expect(inits[0]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(inits[0]!.headers).toBeUndefined();
  });
  test('Spotify: a list as long as Spotify shows says that there may be more', async () => {
    const many = Array.from({ length: LOOKUP.spotify }, (_, i) => spot(`Song ${i}`, 'Somebody'));
    expect(await service(() => answer(shown(many))).lookup.playlist(LINK, '')).toMatchObject({ full: true });
    expect(await service(() => answer(shown(many.slice(1)))).lookup.playlist(LINK, '')).not.toHaveProperty('full');
  });
  test('YouTube: every page, without videos that are gone', async () => {
    const video = (title: string, channel?: string): object => ({ snippet: { title, videoOwnerChannelTitle: channel } });
    const { lookup, asked } = service((url) => (url.pathname.endsWith('/playlists') ? answer({ items: [{ snippet: { title: 'Party' } }] })
      : url.searchParams.get('pageToken') ? answer({ pageInfo: { totalResults: 3 }, items: [video('Kesariya', 'Arijit Singh - Topic')] })
        : answer({ pageInfo: { totalResults: 3 }, nextPageToken: 'next', items: [video('Kendrick Lamar - HUMBLE.', 'KendrickLamarVEVO'), video('Deleted video')] })));
    expect(await lookup.playlist('https://music.youtube.com/playlist?list=PLabc', 'my-key')).toMatchObject({ name: 'Party', songs: [{ title: 'HUMBLE.', artist: 'Kendrick Lamar' }, { title: 'Kesariya', artist: 'Arijit Singh' }] });
    expect(asked.every((u) => u.hostname === 'www.googleapis.com')).toBe(true);
  });
  test('every way it can go wrong says what to do', async () => {
    const wrongKey = { error: { message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] } };
    const say = async (link: string, reply: () => Response, key = 'k'): Promise<string> => { const r = await service(reply).lookup.playlist(link, key); return 'error' in r ? r.error : 'no error'; };
    const tube = 'https://youtube.com/playlist?list=PLabc';
    expect(await say(tube, () => answer(wrongKey, 400))).toContain('does not accept this key');
    expect(await say(tube, () => answer({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403))).toContain('used up');
    expect(await say(tube, () => answer({ error: { errors: [{ reason: 'playlistNotFound' }] } }, 404))).toContain('Public or Unlisted');
    expect(await say(tube, () => answer({}), '')).toContain('needs a key');
    expect(await say('https://youtube.com/watch?v=x&list=RDx', () => answer({}))).toContain('every listener');
    expect(await say(tube, () => { throw new Error('offline'); })).toContain('internet');
    expect(await say('https://music.apple.com/in/playlist/x/pl.abcd', () => answer('', 404))).toContain('does not know');
    expect(await say('https://music.apple.com/in/playlist/x/pl.abcd', () => answer('<html></html>'))).toContain('could not be read');
    expect(await say(LINK, () => answer(embed({ status: 404, title: 'Page not found' })))).toContain('Make public');
    expect(await say(LINK, () => answer('', 404))).toContain('Make public');
    expect(await say(LINK, () => answer('<html>changed</html>'))).toContain('Ctrl+A and then Ctrl+C');
    expect(await say(LINK, () => answer('', 429))).toContain('could not be reached');
    expect(await say('https://open.spotify.com/collection/tracks', () => answer(''))).toContain('does not lead to a playlist');
    expect(readSpotifyPage(shown([]))).toBeNull();
    expect(await say('https://evil.example/pl', () => answer(''))).toContain('cannot be read');
  });
});
