import { copyFileSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, ROOT, shot } from './harness';

const FIXTURES = join(ROOT, 'tests/fixtures');

test('B2 MP3, WAV, FLAC, M4A, OGG and AAC import with tags and covers, and a corrupt file gets a clear message', async () => {
  const names = ['tagged.mp3', 'tagged.wav', 'tagged.flac', 'tagged.m4a', 'tagged.ogg', 'plain.aac', 'broken.mp3'];
  const { app, page, errors } = await launch({ env: { VIBE_DJ_DIALOG: names.map((n) => join(FIXTURES, n)).join('|') } });
  await page.evaluate(() => { window.app.openDesk('full'); });
  await page.getByRole('button', { name: 'Add songs' }).click();
  await expect(page.getByRole('dialog')).toContainText('streaming apps are locked');
  await page.getByRole('button', { name: 'Choose files' }).click();
  await expect(page.locator('.result')).toHaveText('6 songs added.', { timeout: 40_000 });
  await expect(page.locator('.problems li')).toHaveText([/broken.*(could not be read|not really music)/i]);
  await shot(page, 'import');
  await page.getByRole('button', { name: 'Close' }).click();
  const tracks = await page.evaluate(() => [...window.app.library.tracks.values()].filter((t) => !t.source.startsWith('practice:')).map((t) => ({ title: t.title, artist: t.artist, genre: t.genre, cover: t.hasCover, bpm: t.analysis?.grid.bpm, duration: t.duration })));
  const by = (title: string) => tracks.find((t) => t.title === title);
  expect(by('Teen Taal')).toMatchObject({ artist: 'Asha Test', genre: 'Bollywood', cover: true });
  expect(by('Flac Song')).toMatchObject({ artist: 'Kishor Test', genre: 'Marathi', cover: true });
  expect(by('Itunes Song')).toMatchObject({ artist: 'Lata Test', genre: 'Pop' });
  expect(by('Wave Song')).toMatchObject({ artist: 'Bhimsen Test', genre: 'House' });
  expect(by('Ogg Song')).toMatchObject({ artist: 'Shreya Test' });
  expect(by('plain')).toBeDefined();
  for (const t of tracks) { expect(t.bpm, t.title).toBeCloseTo(122, 0); expect(t.duration).toBeCloseTo(14, 0); }
  await page.fill('#search', 'teen taal'); await page.locator('.song').first().click(); await page.locator('.song.on .deck-1').click();
  await expect(page.locator('.deck-1 .deck-song strong')).toHaveText('Teen Taal');
  await page.evaluate(() => window.app.engine.play(0));
  await expect.poll(() => page.evaluate(() => window.app.meter.peaks[2])).toBeGreaterThan(0.05);
  await expect(page.locator('.deck-1 .cover')).toBeVisible();
  expect(errors).toEqual([]);
  await app.close();
});

test('C4 search, sort, lists, filter folders, tags and covers stay quick with 2,000 tracks', async () => {
  const { app, page, errors } = await launch({ size: [1920, 1080] });
  await page.evaluate(async () => {
    const { library, bridge } = window.app;
    const base = library.get('practice-glass-garden')!;
    const genres = ['House', 'Bollywood', 'Marathi', 'Hip-hop', 'Pop'];
    const tracks = Array.from({ length: 2000 }, (_, i) => ({
      ...structuredClone(base), id: `many-${i}`, source: `C:\\Songs\\song ${i}.mp3`, title: `Song ${String(i).padStart(4, '0')} ${i % 7 === 0 ? 'मराठी' : 'Raat'}`, artist: `Artist ${i % 83}`, genre: genres[i % 5]!,
      analysis: { ...base.analysis!, grid: { ...base.analysis!.grid, bpm: 80 + (i % 90) } }, energy: (i % 5) + 1, addedAt: i, hasCover: false,
    }));
    await bridge.call('saveTracks', tracks);
  });
  await page.reload();
  await page.waitForFunction(() => window.app?.library.tracks.size === 2012);
  await page.evaluate(() => { window.app.openDesk('full'); });
  await expect(page.locator('.count').first()).toHaveText('2012 songs');
  expect(await page.locator('.song').count()).toBeLessThan(60);
  const timed = async (act: () => Promise<unknown>, check: () => Promise<void>): Promise<number> => { const t = Date.now(); await act(); await check(); return Date.now() - t; };
  const search = await timed(() => page.fill('#search', 'marathi artist 12'), () => expect(page.locator('.count').first()).toHaveText(/^\d{1,2} songs$/));
  const devanagari = await timed(() => page.fill('#search', 'मराठी'), () => expect(page.locator('.count').first()).toHaveText('286 songs'));
  await page.fill('#search', '');
  const sort = await timed(() => page.getByRole('button', { name: 'BPM' }).click(), () => expect(page.locator('.song').first()).toContainText('80.0'));
  await page.getByRole('button', { name: 'BPM' }).click(); await expect(page.locator('.song').first()).toContainText('169.0');
  console.log(`2,000 tracks: search ${search} ms, Devanagari ${devanagari} ms, sort ${sort} ms`);
  for (const ms of [search, devanagari, sort]) expect(ms).toBeLessThan(800);

  await page.getByRole('button', { name: 'New filter folder' }).click();
  await page.keyboard.type('bpm 118-122 and genre'); await page.keyboard.press('Enter');
  await expect(page.locator('.line-input .error')).toContainText('needs a word');
  await page.locator('.line-input input').fill('bpm 118-122 and genre bollywood'); await page.keyboard.press('Enter');
  const inside = await page.evaluate(() => { const { library, desk } = window.app; return library.view(desk.browser.list, '', 'title', false).map((t) => [t.analysis!.grid.bpm, t.genre]); });
  expect(inside.length).toBeGreaterThan(5);
  for (const [bpm, genre] of inside) { expect(bpm).toBeGreaterThanOrEqual(118); expect(bpm).toBeLessThanOrEqual(122); expect(genre).toBe('Bollywood'); }

  await page.getByRole('button', { name: 'All songs' }).click();
  await page.getByRole('button', { name: 'New list', exact: true }).click(); await page.keyboard.type('Friday'); await page.keyboard.press('Enter');
  await expect(page.locator('.empty')).toContainText('This list is empty');
  await page.getByRole('button', { name: 'All songs' }).click();
  await page.fill('#search', 'song 0042'); await page.locator('.song').first().click();
  await page.getByLabel('Add to list').selectOption({ label: 'Friday' });
  await page.getByPlaceholder('Add a tag').fill('Warmup'); await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Energy 4' }).click();
  await shot(page, 'library-2000');
  await page.fill('#search', 'warmup'); await expect(page.locator('.song')).toHaveCount(1);
  await page.getByRole('button', { name: 'Friday' }).click(); await page.fill('#search', ''); await expect(page.locator('.song')).toHaveCount(1);
  await expect.poll(() => page.evaluate(async () => { const b = await window.app.bridge.call('boot'); return [b.lists.length, b.tracks.find((t) => t.id === 'many-42')?.tags, b.tracks.find((t) => t.id === 'many-42')?.energy]; })).toEqual([2, ['warmup'], 4]);
  expect(errors).toEqual([]);
  await app.close();
});

test('E2 cues, grids, lists and settings survive a restart, a moved file can be found again, and a damaged database recovers', async () => {
  const folder = mkdtempSync(join(ROOT, '.tmp/data/songs-'));
  const first = join(folder, 'song.mp3');
  const moved = join(folder, 'moved.mp3');
  copyFileSync(join(FIXTURES, 'tagged.mp3'), first);
  const one = await launch({ env: { VIBE_DJ_DIALOG: first } });
  await one.page.evaluate(async (path) => {
    const { app } = window;
    await app.importSongs([path]);
    app.openDesk('full');
    const song = [...app.library.tracks.values()].find((t) => t.title === 'Teen Taal')!;
    await app.desk.load(0, song.id);
    app.engine.seek(0, 5); app.engine.setHotCue(0, 2); app.engine.setCue(0, 3);
    app.openGrid(0); app.grid!.setBpm(61); app.grid!.setBeats(7);
    app.library.addList('Sunday', 'list');
    await app.saveSettings({ curve: 'scratch', stemCacheGb: 7 });
    await app.library.flush();
  }, first);
  const { dataDir } = one;
  await one.app.close();
  copyFileSync(first, moved);
  writeFileSync(first, ''); // stands for a file that went away: the path no longer holds the song
  const { rmSync } = await import('node:fs');
  rmSync(first);

  const two = await launch({ dataDir, env: { VIBE_DJ_DIALOG: moved } });
  const read = () => two.page.evaluate(() => { const { library, settings, engine } = window.app; const t = [...library.tracks.values()].find((x) => x.title === 'Teen Taal')!; return { cue: t.cue, hot: t.hotCues[2]?.time, bpm: t.analysis?.grid.bpm, beats: t.analysis?.grid.beatsPerBar, lists: library.lists.map((l) => l.name), curve: settings.curve, engineCurve: engine.curve, gb: settings.stemCacheGb, missing: t.missing, id: t.id }; });
  const kept = await read();
  expect(kept).toMatchObject({ bpm: 61, beats: 7, lists: ['Sunday'], curve: 'scratch', engineCurve: 'scratch', gb: 7, missing: true });
  expect(kept.hot).toBeGreaterThan(4); expect(kept.cue).toBeGreaterThan(2);
  await two.page.evaluate((id) => { window.app.openDesk('full'); window.app.desk.browse({ selected: id }); }, kept.id);
  await two.page.getByRole('button', { name: 'Find file' }).click();
  await expect.poll(async () => (await read()).missing).toBe(false);
  await two.app.close();

  writeFileSync(join(dataDir, 'vibe.db'), 'this is not a database');
  for (const extra of ['vibe.db-wal', 'vibe.db-shm']) if (existsSync(join(dataDir, extra))) rmSync(join(dataDir, extra));
  const three = await launch({ dataDir });
  expect(await three.page.evaluate(() => ({ message: window.app.boot.recovered, lists: window.app.library.lists.map((l) => l.name), songs: window.app.library.tracks.size }))).toMatchObject({ message: expect.stringMatching(/backup/i) as unknown, lists: ['Sunday'], songs: 13 });
  await three.app.close();
});
