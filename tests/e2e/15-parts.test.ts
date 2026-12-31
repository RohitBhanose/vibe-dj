import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { DESK } from '@/shared/tuning';
import { launch, prepared, ROOT, shot, type Running } from './harness';
import { Player } from './player';
import { song } from './song-file';

let run: Running;
test.beforeAll(async () => {
  const folder = mkdtempSync(join(ROOT, '.tmp/data/songs-'));
  const files = ([['Night Bus', 118], ['Copper Sky', 124]] as const).map(([name, bpm]) => { const path = join(folder, `${name}.wav`); song(path, bpm, 0.8, 500); return path; });
  run = await launch({ env: { VIBE_DJ_PYTHON: join(ROOT, '.tmp/no-python') } });
  await prepared(run.page);
  await run.page.evaluate((paths) => window.app.importSongs(paths), files);
  await run.page.waitForFunction(() => !window.app.library.busy);
});
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

const idOf = (title: string): Promise<string> => run.page.evaluate((t) => [...window.app.library.tracks.values()].find((x) => x.title === t)!.id, title);
const heard = (): Promise<string[]> => run.page.evaluate(() => (['vocal', 'kick', 'hihat', 'bass', 'melody'] as const).filter((x) => window.app.engine.partOn(0, x)));

test('Acapella on a song in one piece takes it apart while it plays on, and then every part has its button', async () => {
  test.setTimeout(120_000);
  const { page } = run;
  const p = new Player(page);
  await page.evaluate((id) => window.app.desk.load(0, id), await idOf('Night Bus'));
  await p.click('1.play');
  const start = await page.evaluate(() => ({ at: window.app.engine.position(0), time: window.app.engine.now() }));
  await p.click('1.acapella');
  await expect(page.getByText('Taking Night Bus apart first.')).toBeVisible();
  await expect(page.getByText('Night Bus is in parts now.')).toBeVisible({ timeout: 90_000 });
  const end = await page.evaluate(() => ({ at: window.app.engine.position(0), time: window.app.engine.now(), playing: window.app.engine.decks[0].playing }));
  expect(end.playing).toBe(true);
  // It never stopped and never jumped.
  expect(Math.abs(end.at - start.at - (end.time - start.time))).toBeLessThan(0.02);

  await p.click('1.acapella');
  await expect.poll(heard).toEqual(['vocal']);
  await expect(p.control('1.acapella')).toHaveClass(/lit/);
  await p.click('1.instrumental');
  await expect.poll(heard).toEqual(['kick', 'hihat', 'bass', 'melody']);
  await p.click('1.instrumental');
  await expect.poll(heard).toHaveLength(5);
  await page.evaluate(() => window.app.desk.setPadPage(0, 'stems'));
  // On the pads: Kick and Hi-hat take half of the drums out each.
  await page.getByRole('button', { name: /^Pad 6: Kick/ }).click();
  await expect.poll(heard).toEqual(['vocal', 'hihat', 'bass', 'melody']);
  await page.getByRole('button', { name: /^Pad 7: Hi-hat/ }).click();
  await expect.poll(heard).toEqual(['vocal', 'bass', 'melody']);
  await shot(page, 'parts-of-a-song');
  await page.getByRole('button', { name: /^Pad 8: All back/ }).click();
  await expect.poll(heard).toHaveLength(5);
});

test('Load and other buttons pressed many times at once never freeze the desk', async () => {
  test.setTimeout(120_000);
  const { page } = run;
  await page.evaluate(async (id) => { const { app } = window; if (!app.loader.stems.ready[id]) { app.stems.add([id]); } }, await idOf('Copper Sky'));
  await page.waitForFunction(() => window.app.stems.jobs.length === 0, null, { timeout: 90_000 });
  const seen = await page.evaluate(async (ids) => {
    const { desk, engine, controls } = window.app;
    let last = performance.now(), worst = 0;
    const clock = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 5);
    const buttons = ['1.play', '2.play', '1.sync', '1.acapella', '2.instrumental', '1.fx-echo', '2.loop', '1.pad1', '2.pad6', '1.backspin'];
    const jobs: Promise<boolean>[] = [];
    for (let i = 0; i < 12; i++) {
      jobs.push(desk.load(i % 2 ? 1 : 0, ids[(i >> 1) % 2]!, { force: true }));
      for (const id of buttons) { controls.get(id).down(); controls.get(id).up(); }
      await new Promise((r) => setTimeout(r, 60));
    }
    await Promise.all(jobs);
    await new Promise((r) => setTimeout(r, 500));
    clearInterval(clock);
    return { worst, songs: engine.decks.map((d) => d.track?.id), stems: engine.decks.map((d) => d.hasStems), busy: desk.busy };
  }, [await idOf('Night Bus'), await idOf('Copper Sky')]);
  console.log(`longest standstill ${Math.round(seen.worst)} ms`);
  expect(seen.worst).toBeLessThan(DESK.standstillMs);
  // The last press of each deck is what lies there.
  expect(seen).toMatchObject({ songs: [await idOf('Copper Sky'), await idOf('Copper Sky')], stems: [true, true], busy: false });
});
