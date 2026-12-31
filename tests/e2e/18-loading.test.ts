import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, ROOT, shot, type Running } from './harness';
import { song } from './song-file';

let run: Running;
let folder: string;
const NAMES = ['Night Bus', 'Copper Sky', 'Paper Moon', 'Low Tide', 'Red Kite', 'Last Tram'];
test.beforeAll(async () => {
  mkdirSync(join(ROOT, '.tmp/data'), { recursive: true });
  folder = mkdtempSync(join(ROOT, '.tmp/data/loading-'));
  const genre = { results: NAMES.map((trackName) => ({ trackName, artistName: 'Asha Rao', primaryGenreName: 'Pop' })) };
  writeFileSync(join(folder, 'answers.json'), JSON.stringify({ 'itunes.apple.com': genre, 'musicbrainz.org': { recordings: [] }, 'api.reccobeats.com': { content: [] } }));
  run = await launch({ at: 'map', size: [1280, 720], env: { VIBE_DJ_ANSWERS: join(folder, 'answers.json') } });
});
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

/** Everything the bars show from now on, because some are gone within a second. */
const watch = (): Promise<void> => run.page.evaluate(() => {
  const seen: string[] = [];
  (window as unknown as { seen: string[] }).seen = seen;
  const look = (): void => { for (const b of document.querySelectorAll('[role=progressbar]')) { const line = `${b.getAttribute('aria-label')} ${b.getAttribute('aria-valuenow') ?? 'moving'}`; if (seen.at(-1) !== line) seen.push(line); } };
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
});
const seen = (): Promise<string[]> => run.page.evaluate(() => (window as unknown as { seen: string[] }).seen);
/** The numbers of one bar. They only ever grow, and stay below a hundred until it is done. */
const numbers = async (label: string): Promise<number[]> => (await seen()).filter((l) => l.startsWith(`${label} `) && !l.endsWith('moving')).map((l) => Number(l.split(' ').at(-1)));

test('adding songs shows how many percent are done', async () => {
  const { page } = run;
  const files = NAMES.map((name, i) => { const path = join(folder, `Asha Rao - ${name}.wav`); song(path, 100 + i * 4, 0.8, 300); return path; });
  await watch();
  const adding = page.evaluate((paths) => window.app.importSongs(paths), files);
  await expect(page.locator('.home-bar [role=progressbar][aria-valuenow]')).toBeVisible({ timeout: 30_000 });
  await shot(page, 'loading-songs');
  await adding;
  const steps = await numbers('Listening for the beat');
  expect(steps.length).toBeGreaterThan(2);
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
  await expect(page.getByRole('progressbar')).toHaveCount(0);
});

test('a deck shows a moving bar until its song is there, also when another song was on it', async () => {
  const { page } = run;
  await page.getByRole('button', { name: 'Full desk' }).click();
  await page.waitForSelector('main.desk');
  for (const name of ['Night Bus', 'Copper Sky']) {
    await watch();
    await page.evaluate(async (title) => { const { app } = window; const t = [...app.library.tracks.values()].find((x) => x.title === title)!; await app.desk.load(0, t.id, { force: true }); }, name);
    expect(await seen()).toContain(`Loading ${name} moving`);
    await expect(page.locator('.deck-1 .deck-song strong')).toHaveText(name);
    await expect(page.getByRole('progressbar')).toHaveCount(0);
  }
  // Held still for the picture.
  await page.evaluate(() => { const { desk, library } = window.app; desk.loading[1] = [...library.tracks.values()].find((t) => t.title === 'Red Kite')!.id; desk.changed(); });
  await expect(page.getByRole('progressbar', { name: 'Loading Red Kite' })).toBeVisible();
  await shot(page, 'loading-deck');
  await page.evaluate(() => { const { desk } = window.app; desk.loading[1] = null; desk.changed(); });
});

test('Pairs shows how far the search is', async () => {
  const { page } = run;
  await page.evaluate(() => { window.app.home(); window.app.open({ name: 'pairs' }); });
  await watch();
  // With so many songs the app has to wait between its questions, as with a real playlist.
  await page.locator('#pairs-text').fill([...NAMES, ...Array.from({ length: 14 }, (_, i) => `Song number ${i + 1}`)].map((n) => `${n} - Asha Rao`).join('\n'));
  await page.getByRole('button', { name: 'Find pairs' }).click();
  await expect(page.getByRole('progressbar', { name: 'Looking up songs' })).toBeVisible();
  await expect(page.locator('.pairs-page [aria-valuenow]')).toBeVisible({ timeout: 30_000 });
  await shot(page, 'loading-pairs');
  await page.waitForFunction(() => window.app.pairs.busy === null, null, { timeout: 60_000 });
  const steps = await numbers('Looking up songs');
  expect(steps.length).toBeGreaterThan(0);
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
  await expect(page.getByRole('progressbar')).toHaveCount(0);
});
