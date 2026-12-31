import { describe, expect, test } from 'vitest';
import { camelotOf } from '@/analysis/key';
import { allPairs, bestPairs, keyFit, lacking, pairOf, tempoGap, type Song } from '@/pairs/match';
import { baseTitle, pickRecording, sameArtist, sameRecording, sameSong, versionOf } from '@/pairs/names';
import { fromLine, fromVideo, playlistOf, readPasted } from '@/pairs/source';
import { FAMILIES, familyOf, feel, kindOf, kinship } from '@/pairs/vibe';
import { PAIR } from '@/shared/tuning';

const vibe = (energy: number, acoustic: number, dance: number, mood: number, instrumental = 0): Song['vibe'] => ({ energy, acoustic, dance, mood, instrumental });
const make = (title: string, artist: string, genres: string[], bpm: number, note: number, major: 0 | 1, feelOf: Song['vibe']): Song =>
  ({ id: title, title, artist, file: null, bpm, key: camelotOf(note, major === 1), kind: kindOf(title, genres), vibe: feelOf, told: true });

/** Genres from Apple, tempo, key and mood from ReccoBeats, as they were on 31 December 2026. */
const REAL = {
  kesariya: make('Kesariya', 'Arijit Singh', ['Bollywood', 'Bollywood'], 94, 0, 1, vibe(0.574, 0.572, 0.577, 0.436)),
  tumHiHo: make('Tum Hi Ho', 'Arijit Singh', ['Bollywood'], 94, 5, 0, vibe(0.451, 0.788, 0.529, 0.309)),
  badtameez: make('Badtameez Dil', 'Benny Dayal', ['Bollywood'], 106, 2, 0, vibe(0.932, 0.24, 0.806, 0.792)),
  chashma: make('Kala Chashma', 'Badshah', ['Soundtrack', 'Bollywood'], 106, 0, 1, vibe(0.856, 0.0984, 0.801, 0.919)),
  zingaat: make('Zingaat', 'Ajay-Atul', ['Soundtrack', 'Bollywood', 'Marathi'], 130, 6, 0, vibe(0.788, 0.355, 0.834, 0.703, 0.288)),
  mirchi: make('Mirchi', 'DIVINE', ['Hip-Hop/Rap'], 130, 6, 1, vibe(0.608, 0.142, 0.871, 0.818)),
  humble: make('HUMBLE.', 'Kendrick Lamar', ['Hip-Hop/Rap'], 150, 1, 0, vibe(0.621, 0.000282, 0.908, 0.421)),
  sicko: make('SICKO MODE', 'Travis Scott', ['Hip-Hop/Rap'], 155, 8, 1, vibe(0.73, 0.00513, 0.834, 0.446)),
  levitating: make('Levitating', 'Dua Lipa', ['Pop'], 103, 6, 0, vibe(0.884, 0.0561, 0.695, 0.914)),
  blinding: make('Blinding Lights', 'The Weeknd', ['R&B/Soul'], 171, 1, 1, vibe(0.73, 0.00143, 0.513, 0.334)),
  strobe: make('Strobe', 'deadmau5', ['Dance'], 128, 8, 0, vibe(0.446, 0.00986, 0.44, 0.0359, 0.929)),
  kunFaya: make('Kun Faya Kun', 'A.R. Rahman', ['Bollywood'], 88, 1, 1, vibe(0.378, 0.679, 0.362, 0.575)),
  yaman: make('Raag Yaman', 'Bhimsen Joshi', ['Indian Classical', 'Devotional & Spiritual'], 142, 5, 0, vibe(0.507, 0.835, 0.223, 0.213, 0.0527)),
  bhairavi: make('Raga Bhairavi', 'Ravi Shankar', ['Indian Classical', 'Indian Pop', 'Worldwide'], 152, 5, 1, vibe(0.261, 0.716, 0.287, 0.294)),
  chalisa: make('Shree Hanuman Chalisa', 'Hariharan', ['Devotional & Spiritual'], 91, 4, 1, vibe(0.885, 0.545, 0.589, 0.831)),
};
const all = Object.values(REAL);

describe('songs that go together', () => {
  test('a raga never meets hip-hop, dance or pop, even at the same tempo and in the same key', () => {
    for (const calm of [REAL.yaman, REAL.bhairavi, REAL.chalisa]) for (const other of [REAL.humble, REAL.sicko, REAL.mirchi, REAL.strobe, REAL.levitating, REAL.chashma, REAL.badtameez]) {
      expect(pairOf({ ...calm, bpm: other.bpm, key: other.key }, other), `${calm.title} with ${other.title}`).toEqual([]);
    }
  });
  test('it holds without knowing the sound, and when only the title says that it is a raga', () => {
    const { humble } = REAL;
    expect(pairOf({ ...REAL.yaman, bpm: 150, key: humble.key, vibe: null }, { ...humble, vibe: null })).toEqual([]);
    expect(kindOf('Raga - Bhairavi (Ali Akbar Khan)', ['Indian Pop'])).toBe('raga');
    expect(kindOf('Raga (Trap Remix)', ['Hip-Hop/Rap'])).toBe('hiphop');
  });
  test('real songs that people do play together are found', () => {
    const names = allPairs(all).filter((p) => p.kind === 'mix').map((p) => [p.a.title, p.b.title].sort().join(' + '));
    console.log(allPairs(all).map((p) => `${p.kind} ${p.score.toFixed(2)} ${p.a.title} + ${p.b.title}: ${p.why.join('; ')}`).join('\n'));
    expect(names).toEqual(expect.arrayContaining(['Badtameez Dil + Kala Chashma', 'Kesariya + Tum Hi Ho', 'Mirchi + Zingaat', 'HUMBLE. + SICKO MODE', 'Kala Chashma + Levitating']));
    // A love song beside a dance number, at a tempo near enough.
    expect(names).not.toContain('Badtameez Dil + Kesariya');
  });
  test('two songs of one kind with another mood are kept apart', () => {
    expect(pairOf({ ...REAL.tumHiHo, bpm: 106 }, REAL.badtameez)).toEqual([]);
  });
  test('related genres do not excuse another mood: a gentle film song and a rap song stay apart', () => {
    const kabira = make('Kabira', 'Tochi Raina', ['Bollywood'], 84, 0, 0, vibe(0.45, 0.7, 0.5, 0.4)), rap = make('Speech', 'Somebody', ['Punjabi Pop'], 84, 0, 0, vibe(0.75, 0.1, 0.8, 0.6));
    expect(pairOf(kabira, rap)).toEqual([]);
  });
  test('nobody guesses: without a tempo or a genre there is no pair, and the song says what is missing', () => {
    const { humble, sicko } = REAL;
    expect(pairOf({ ...humble, kind: null }, sicko)).toEqual([]);
    expect(pairOf({ ...humble, bpm: null }, sicko)).toEqual([]);
    expect([lacking(humble), lacking({ ...humble, kind: null }), lacking({ ...humble, bpm: null, kind: null })]).toEqual([null, 'Genre not known', 'Nothing known']);
  });
  test('a mashup needs keys that fit and a singer, and the more danceable song gives the music', () => {
    const a = { ...REAL.humble, key: '8A' }, b = { ...REAL.sicko, bpm: 152, key: '9A' };
    const mashup = pairOf(b, a).find((p) => p.kind === 'mashup')!;
    expect([mashup.a.title, mashup.b.title]).toEqual(['HUMBLE.', 'SICKO MODE']);
    expect(pairOf(a, { ...b, key: '2B' }).map((p) => p.kind)).toEqual(['mix']);
    const silent = (s: Song): Song => ({ ...s, vibe: { ...s.vibe!, instrumental: 0.9 } });
    expect(pairOf(silent(a), silent(b)).map((p) => p.kind)).toEqual(['mix']);
    expect(pairOf(a, silent(b)).find((p) => p.kind === 'mashup')!.a.title).toBe('SICKO MODE');
  });
  test('two recordings of one song are not a pair', () => {
    expect(pairOf(REAL.kesariya, { ...REAL.kesariya, id: 'x', title: 'Kesariya (Dance Mix)' })).toEqual([]);
  });
  test('tempo counts half and double time, and keys go round the circle', () => {
    expect(tempoGap(150, 75)).toEqual({ times: 2, gap: 0 });
    expect(tempoGap(75, 150)).toEqual({ times: 0.5, gap: 0 });
    expect(tempoGap(100, 104).gap).toBeCloseTo(0.04);
    expect([keyFit('8A', '8A'), keyFit('8A', '8B'), keyFit('12A', '1A'), keyFit('8A', '2B')]).toEqual([1, 0.9, 0.85, 0.1]);
    expect([camelotOf(0, true), camelotOf(9, false), camelotOf(6, true)]).toEqual(['8B', '8A', '2B']);
  });
  test('no song fills the whole list, but picking one shows everything it goes with', () => {
    const many = Array.from({ length: 30 }, (_, i): Song => ({ ...REAL.humble, id: `s${i}`, title: `Song ${i}`, bpm: 100 + (i % 5) }));
    const pairs = allPairs(many);
    const counts = new Map<string, number>();
    for (const p of bestPairs(pairs, 'mix', null)) for (const s of [p.a, p.b]) counts.set(s.id, (counts.get(s.id) ?? 0) + 1);
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(PAIR.each);
    expect(bestPairs(pairs, 'mix', 's0')).toHaveLength(29);
  });
  test('500 songs are compared in a moment', () => {
    const many = Array.from({ length: 500 }, (_, i): Song => ({ ...all[i % all.length]!, id: `s${i}`, title: `Song ${i}` }));
    const start = performance.now();
    allPairs(many);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe('genres', () => {
  test('names from tags and shops lead to their family', () => {
    const names: Record<string, string | null> = {
      'Hip-Hop/Rap': 'hiphop', 'R&B/Soul': 'rnb', 'Indian Classical': 'raga', 'Hindustani Classical': 'raga', Classical: 'classical', Bollywood: 'film', Marathi: 'film', 'Punjabi Pop': 'punjabi', 'Indian Pop': 'pop',
      'Devotional & Spiritual': 'devotional', Ghazals: 'ghazal', Dance: 'dance', 'Deep House': 'dance', Dancehall: 'reggae', 'Alternative Rock': 'rock', Electronica: 'dance', 'New Age': 'calm', Worldwide: null, '': null,
    };
    for (const [name, family] of Object.entries(names)) expect(familyOf(name), name).toBe(family);
  });
  test('a narrow name counts more than a vague one', () => {
    expect(kindOf('Aaj Jaane Ki Zid Na Karo', ['Indian Pop', 'Worldwide', 'Ghazals'])).toBe('ghazal');
    expect(kindOf('Clair de Lune', ['Easy Listening', 'New Age', 'Classical'])).toBe('classical');
    expect(kindOf('Lose Yourself', ['Soundtrack', 'Hip-Hop/Rap'])).toBe('hiphop');
    expect(kindOf('Something', ['Worldwide'])).toBeNull();
  });
  test('every family has a place beside every other, the same both ways', () => {
    for (const a of FAMILIES) for (const b of FAMILIES) { expect(kinship(a, b)).toBe(kinship(b, a)); expect(kinship(a, b)).toBeLessThanOrEqual(1); }
    expect(feel({ kind: null, vibe: REAL.humble.vibe }, REAL.sicko)).toBeNull();
  });
});

describe('names of songs', () => {
  test('film, guests and labels do not matter, versions do', () => {
    expect(baseTitle('Kesariya (From "Brahmastra")')).toBe('kesariya');
    expect(baseTitle('Mirchi (feat. MC Altaf, Stylo G & Phenom)')).toBe(baseTitle('Mirchi'));
    expect(['Kesariya (Dance Mix)', 'Strobe - Radio Edit', 'Live Forever', 'One More Time (Unplugged)', 'Tum Hi Ho [Slowed + Reverb]', 'Yellow - 2011 Remastered', 'Kesariya (From "Brahmastra")'].map(versionOf)).toEqual(['remix', '', '', 'live', 'slowed', '', '']);
    expect(sameArtist('Arijit Singh', 'Pritam, Arijit Singh & Amitabh Bhattacharya')).toBe(true);
    expect(sameArtist('Ajay-Atul', 'Ajay Gogavale & Atul Gogavale')).toBe(true);
    expect(sameArtist('A.R. Rahman', 'AR Rahman')).toBe(true);
    expect(sameArtist('Arijit Singh', 'Diljit Singh')).toBe(false);
    expect(sameSong({ title: 'Arijit Singh', artist: 'Kesariya' }, { title: 'Kesariya', artist: 'Arijit Singh' })).toBe(true);
    expect(baseTitle('केसरिया')).not.toBe(baseTitle('ज़िंगाट'));
  });
  test('the numbers of a remix are never taken for the song, and the length decides between two', () => {
    const song = { title: 'Kesariya', artist: 'Arijit Singh', seconds: 268 };
    expect(sameRecording(song, { title: 'Kesariya (Dance Mix)', artist: 'Arijit Singh', seconds: 268 })).toBe(false);
    expect(pickRecording(song, [{ title: 'Kesariya', artist: 'Arijit Singh', seconds: 180, n: 1 }, { title: 'Kesariya', artist: 'Arijit Singh', seconds: 266, n: 2 }, { title: 'Kesariya', artist: 'Arijit Singh', seconds: 268, n: 3 }])).toMatchObject({ n: 3 });
    expect(pickRecording(song, [{ title: 'Kesariya', artist: 'Somebody Else', seconds: 268 }])).toBeUndefined();
  });
});

describe('what somebody pastes', () => {
  test('links are known by their service, and only their number is used', () => {
    expect(playlistOf('https://music.youtube.com/playlist?list=PLabc_123-x&si=tracking')).toEqual({ service: 'youtube', id: 'PLabc_123-x', country: '' });
    expect(playlistOf('https://music.apple.com/in/playlist/top-100-india/pl.c0e98d24?ls')).toEqual({ service: 'apple', id: 'pl.c0e98d24', country: 'in' });
    expect(playlistOf('https://music.apple.com/in/album/x/1')).toMatchObject({ service: 'apple', id: '' });
    expect(playlistOf('https://music.apple.com.evil.example/in/playlist/x/pl.abcd')).toMatchObject({ service: 'other' });
    expect(readPasted(' https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=1 ')).toMatchObject({ kind: 'link', service: 'spotify' });
    expect(readPasted('https://www.jiosaavn.com/featured/x/y')).toMatchObject({ kind: 'link', service: 'other' });
  });
  test('songs copied in Spotify are links, one to a line', () => {
    const ids = ['7KXjTSCq5nL1LoYtL7XAwS', '0VjIjW4GlUZAMYd2vXMi3b'];
    const links = ids.map((id) => `https://open.spotify.com/track/${id}`);
    for (const text of [links.join('\n'), links.join(' '), [...links, links[0]].join('\r\n'), ids.map((id) => `spotify:track:${id}`).join('\n')]) {
      const read = readPasted(text);
      expect(read.kind === 'songs' && read.songs.map((s) => s.spotify)).toEqual(ids);
    }
    expect(readPasted(links[0]!)).toMatchObject({ kind: 'songs', songs: [{ spotify: ids[0] }] });
  });
  test('lines of text with numbers, lengths and either order', () => {
    expect(fromLine('12. Arijit Singh - Kesariya  4:28')).toEqual({ title: 'Kesariya', artist: 'Arijit Singh', seconds: 268 });
    expect(fromLine('Kesariya by Arijit Singh')).toEqual({ title: 'Kesariya', artist: 'Arijit Singh', seconds: null });
    expect(fromLine('99 Problems')).toEqual({ title: '99 Problems', artist: '', seconds: null });
    expect(readPasted('My list\n\n***\nHUMBLE. - Kendrick Lamar')).toMatchObject({ kind: 'songs', skipped: 1 });
  });
  test('a file from a playlist exporter', () => {
    const csv = '"Track URI","Track Name","Album Name","Artist Name(s)","Duration (ms)"\r\n"spotify:track:7KXjTSCq5nL1LoYtL7XAwS","HUMBLE.","DAMN.","Kendrick Lamar","177000"\r\n"","Hello, ""World""","A","One;Two","200500"\r\n';
    expect(readPasted(csv)).toEqual({ kind: 'songs', skipped: 0, songs: [{ title: 'HUMBLE.', artist: 'Kendrick Lamar', seconds: 177, spotify: '7KXjTSCq5nL1LoYtL7XAwS' }, { title: 'Hello, "World"', artist: 'One;Two', seconds: 200.5 }] });
    expect(readPasted('Title;Artist;Time\nZingaat;Ajay-Atul;3:46')).toMatchObject({ songs: [{ title: 'Zingaat', artist: 'Ajay-Atul', seconds: 226 }] });
  });
  test('titles of videos', () => {
    const named = (title: string, channel: string): [string, string] => { const s = fromVideo(title, channel); return [s.title, s.artist]; };
    expect(named('Kesariya', 'Arijit Singh - Topic')).toEqual(['Kesariya', 'Arijit Singh']);
    expect(named('Kendrick Lamar - HUMBLE.', 'KendrickLamarVEVO')).toEqual(['HUMBLE.', 'Kendrick Lamar']);
    expect(named('Dua Lipa - Levitating Featuring DaBaby (Official Music Video)', 'Dua Lipa')).toEqual(['Levitating Featuring DaBaby', 'Dua Lipa']);
    expect(named('Zingaat - Full Video Song | Sairat | Ajay Atul', 'Zee Music Marathi')).toEqual(['Zingaat', '']);
    expect(named('Levitating (Remix) [Official Audio]', 'Dua Lipa')).toEqual(['Levitating (Remix)', 'Dua Lipa']);
  });
});
