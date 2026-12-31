import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, prepared, ROOT, shot, type Running } from './harness';
import { song } from './song-file';

/** What the services answer in this test. The songs, tempos and moods are the ones they really gave on 31 December 2026, the two files are ours. */
const SONGS: [title: string, artist: string, genre: string, tempo: number, key: number, mode: number, energy: number, acoustic: number, dance: number, mood: number][] = [
  ['Night Bus', 'Asha Rao', 'Hip-Hop/Rap', 118, 9, 0, 0.7, 0.05, 0.85, 0.5],
  ['Copper Sky', 'Dev Kale', 'Hip-Hop/Rap', 120, 9, 0, 0.66, 0.08, 0.8, 0.45],
  ['Kala Chashma', 'Badshah', 'Bollywood', 106, 0, 1, 0.856, 0.0984, 0.801, 0.919],
  ['Badtameez Dil', 'Benny Dayal', 'Bollywood', 106, 2, 0, 0.932, 0.24, 0.806, 0.792],
  ['HUMBLE.', 'Kendrick Lamar', 'Hip-Hop/Rap', 150, 1, 0, 0.621, 0.000282, 0.908, 0.421],
  // The raga has the tempo and the key of the song above.
  ['Raag Yaman', 'Bhimsen Joshi', 'Indian Classical', 150, 1, 0, 0.507, 0.835, 0.223, 0.213],
];
const code = (i: number): string => `TESTX000000${i}`;
// People write it both ways.
const list = `${SONGS.map(([t, a], i) => (i % 2 ? `${a} - ${t}` : `${t} - ${a}`)).join('\n')}\nNobody Knows - Lost Tape`;
const answers = {
  ...Object.fromEntries(SONGS.flatMap(([title, artist, genre]) => [`${title} ${artist}`, `${artist} ${title}`].map((words) => [`search?term=${words}`, { results: [{ trackName: title, artistName: artist, primaryGenreName: genre }] }]))),
  'itunes.apple.com/lookup': { results: SONGS.map(([, , genre], i) => ({ trackId: 100 + i, primaryGenreName: genre })) },
  'itunes.apple.com/search': { results: [] },
  'musicbrainz.org': { recordings: SONGS.map(([title, artist], i) => ({ title, isrcs: [code(i)], 'artist-credit': [{ name: artist }] })) },
  'audio-features': { content: SONGS.map(([, , , tempo, key, mode, energy, acousticness, danceability, valence], i) => ({ isrc: code(i), tempo, key, mode, energy, acousticness, danceability, valence, instrumentalness: 0 })) },
  'track/search': { content: [] },
  'open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M': `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { name: 'Shared in Spotify', trackList: SONGS.map(([title, subtitle], i) => ({ uri: `spotify:track:${String(i).padStart(22, '0')}`, title, subtitle, duration: 200000 })) } } } } } })}</script>`,
  'open.spotify.com/embed/playlist/0000000000000000000000': `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { status: 404 } } })}</script>`,
  'music.apple.com/in/playlist/pl.party': `<script type="application/ld+json">${JSON.stringify({ name: 'Party of six', numTracks: 9 })}</script><script type="application/json" id="serialized-server-data">${JSON.stringify({ items: SONGS.map(([title, artistName], i) => ({ title, artistName, duration: null, contentDescriptor: { kind: 'song', identifiers: { storeAdamID: String(100 + i) } } })) })}</script>`,
};

let run: Running;
let folder: string;
test.beforeAll(async () => {
  mkdirSync(join(ROOT, '.tmp/data'), { recursive: true });
  folder = mkdtempSync(join(ROOT, '.tmp/data/pairs-'));
  const files = ([['Asha Rao - Night Bus', 118], ['Dev Kale - Copper Sky', 120]] as const).map(([name, bpm]) => { const path = join(folder, `${name}.wav`); song(path, bpm, 0.8, 500); return path; });
  writeFileSync(join(folder, 'answers.json'), JSON.stringify(answers));
  writeFileSync(join(folder, 'list.csv'), `Track Name,Artist Name(s)\n${SONGS.map(([t, a]) => `${t},${a}`).join('\n')}\n`);
  run = await launch({ at: 'map', env: { VIBE_DJ_ANSWERS: join(folder, 'answers.json'), VIBE_DJ_PYTHON: join(ROOT, '.tmp/no-python') } });
  await prepared(run.page);
  await run.page.evaluate((paths) => window.app.importSongs(paths), files);
  await run.page.waitForFunction(() => !window.app.library.busy);
});
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

const box = (): ReturnType<Running['page']['locator']> => run.page.locator('#pairs-text');
const open = async (): Promise<void> => { await run.page.evaluate(() => window.app.home()); await run.page.getByRole('button', { name: 'Pairs', exact: true }).click(); };
const paste = async (text: string): Promise<void> => { await box().fill(text); await run.page.getByRole('button', { name: 'Find pairs' }).click(); };
const ready = (): Promise<unknown> => run.page.waitForFunction(() => window.app.pairs.busy === null, null, { timeout: 60_000 });
const titles = (): Promise<string[]> => run.page.locator('[data-pair]').evaluateAll((rows) => rows.map((r) => [...r.querySelectorAll('.pair-song strong')].map((s) => s.textContent).sort().join(' + ')));

test('pasted songs become pairs that fit in tempo and feel, and a raga is never put beside hip-hop', async () => {
  const { page } = run;
  await open();
  await expect(page.getByRole('note')).toContainText('Rare and less popular songs, and remixes, live or other versions of a song, may be matched wrongly');
  await expect(page.getByText('Your data stays here.')).toBeVisible();
  await shot(page, 'pairs-empty');
  await paste(list);
  await ready();
  expect(await titles()).toEqual(expect.arrayContaining(['Copper Sky + Night Bus', 'Badtameez Dil + Kala Chashma']));
  expect((await titles()).filter((t) => t.includes('Raag Yaman'))).toEqual([]);
  await expect(page.getByText('7 songs, 2 of them yours as files. 1 could not be compared.')).toBeVisible();
  await expect(page.getByText('Nothing known')).toBeVisible();
  await expect(page.locator('.pairs-songs li').first().locator('.pair-song')).toHaveText('Night BusAsha Rao');
  await shot(page, 'pairs-found');
  // One song, and what goes with it.
  await page.getByRole('button', { name: /^Kala Chashma/ }).click();
  expect(await titles()).toEqual(['Badtameez Dil + Kala Chashma']);
  await page.getByRole('button', { name: /^Raag Yaman/ }).click();
  await expect(page.getByText('No two songs here are close enough in tempo and feel.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all' }).click();
  await page.getByRole('button', { name: 'For a mashup' }).click();
  expect(await titles()).toContain('Copper Sky + Night Bus');
  await shot(page, 'pairs-mashup');
  // On the smallest window everything is still in reach.
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'pairs-small');
  const row = await page.locator('[data-pair]').first().boundingBox();
  expect(row!.y + row!.height).toBeLessThan(720);
  await page.evaluate(() => window.app.home());
  await shot(page, 'pairs-on-the-map');
  const bar = await page.locator('.home-bar').evaluate((el) => ({ needs: el.scrollWidth, has: el.clientWidth }));
  expect(bar.needs).toBeLessThanOrEqual(bar.has);
  await page.setViewportSize({ width: 1536, height: 816 });
  await open();
});

test('Try it puts both songs on the desk with Sync on, and the page is still there afterwards', async () => {
  const { page } = run;
  await page.getByRole('button', { name: 'To mix' }).click();
  await page.locator('[data-pair]', { hasText: 'Night Bus' }).getByRole('button', { name: 'Try it' }).click();
  await page.waitForSelector('main.desk');
  await page.waitForFunction(() => window.app.engine.decks.every((d) => d.track) && window.app.engine.decks[1].sync);
  expect(await page.evaluate(() => window.app.engine.decks.map((d) => d.track!.title).sort())).toEqual(['Copper Sky', 'Night Bus']);
  await expect(page.getByText(/Press Play on deck 1/)).toBeVisible();
  expect(await page.evaluate(() => Math.abs(window.app.engine.bpm(0)! - window.app.engine.bpm(1)!))).toBeLessThan(0.05);
  await open();
  expect((await titles()).length).toBeGreaterThan(0);
});

test('a mashup leaves the music of one and the voice of the other, once both are in parts', async () => {
  test.setTimeout(150_000);
  const { page } = run;
  await page.getByRole('button', { name: 'For a mashup' }).click();
  await page.locator('[data-pair]', { hasText: 'Night Bus' }).getByRole('button', { name: 'Try it' }).click();
  await expect(page.getByText(/Taking the songs apart first/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^The music of .* is on deck 1, the voice of/)).toBeVisible({ timeout: 120_000 });
  const parts = await page.evaluate(() => ([0, 1] as const).map((d) => (['vocal', 'drums', 'bass', 'melody'] as const).filter((s) => window.app.engine.decks[d].stems[s])));
  expect(parts).toEqual([['drums', 'bass', 'melody'], ['vocal']]);
  await open();
});

test('a link of Apple Music, a list file and the songs in the app all work', async () => {
  const { page } = run;
  await paste('https://music.apple.com/in/playlist/party/pl.party?l=en');
  await ready();
  await expect(page.getByRole('heading', { name: 'Party of six' })).toBeVisible();
  await expect(page.getByText('Only the first 6 of 9 songs could be read.')).toBeVisible();
  await page.getByRole('button', { name: 'To mix' }).click();
  expect(await titles()).toContain('Badtameez Dil + Kala Chashma');
  await page.locator('input[type=file]').setInputFiles(join(folder, 'list.csv'));
  await page.waitForFunction(() => window.app.pairs.name === 'Pasted songs' && window.app.pairs.busy === null);
  expect(await titles()).toContain('Badtameez Dil + Kala Chashma');
  await page.getByLabel('Songs already in VIBE DJ').selectOption('mine');
  await page.waitForFunction(() => window.app.pairs.name === 'My songs' && window.app.pairs.busy === null);
  expect(await titles()).toEqual(['Copper Sky + Night Bus']);
});

test('the link of a Spotify playlist is enough', async () => {
  const { page } = run;
  await paste('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc');
  await ready();
  await expect(page.getByRole('heading', { name: 'Shared in Spotify' })).toBeVisible();
  await page.getByRole('button', { name: 'To mix' }).click();
  expect(await titles()).toEqual(expect.arrayContaining(['Copper Sky + Night Bus', 'Badtameez Dil + Kala Chashma']));
  expect((await titles()).filter((t) => t.includes('Raag Yaman'))).toEqual([]);
  await shot(page, 'pairs-spotify');
});

test('links that cannot be read say what to do instead, and the YouTube key is asked for once', async () => {
  const { page } = run;
  await paste('https://open.spotify.com/playlist/0000000000000000000000');
  await expect(page.getByRole('alert')).toContainText('choose Make public');
  await paste('https://www.jiosaavn.com/featured/x/y');
  await expect(page.getByRole('alert')).toContainText('Paste the songs instead');
  await paste('');
  await expect(page.getByRole('alert')).toContainText('Paste a link or some songs first');
  await box().fill('https://music.youtube.com/playlist?list=PLabc');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Find pairs' })).toBeDisabled();
  await shot(page, 'pairs-key');
  await page.getByRole('button', { name: 'Open the Google page' }).click();
  await page.getByLabel('YouTube key').fill('a-key');
  await page.getByRole('button', { name: 'Keep the key' }).click();
  await page.getByRole('button', { name: 'Find pairs' }).click();
  // Nothing answers for YouTube here.
  await expect(page.getByRole('alert')).toContainText('Check your internet connection');
  await page.getByRole('button', { name: 'Change the YouTube key' }).click();
  await expect(page.getByLabel('YouTube key')).toBeVisible();
});

test('the window itself reaches nothing outside this computer', async () => {
  const reached = await run.page.evaluate(() => fetch('https://api.reccobeats.com/v1/track').then(() => true, () => false));
  expect(reached).toBe(false);
  // That was us, and the browser complains about it.
  run.errors.length = 0;
});
