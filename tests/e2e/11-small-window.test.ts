import { expect, test } from '@playwright/test';
import { DRILLS } from '@/lessons/curriculum';
import { launch, type Running } from './harness';

// The smallest size the app is made for. What a drill asks him to press must be there without scrolling or searching.
let run: Running;
test.beforeAll(async () => {
  run = await launch({ size: [1280, 720], at: 'map' });
  await run.page.evaluate(() => window.app.saveSettings({ openAll: true, latency: { [window.app.latencyKey]: 20 } }));
});
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

for (const level of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) test(`E5 level ${level} at 1280x720: the first thing to press is in sight in every drill, and no title is cut off beside it`, async () => {
  test.setTimeout(90_000);
  const { page } = run;
  const wrong: string[] = [];
  for (const id of DRILLS.filter((d) => d.level === level).map((d) => d.id)) {
    await page.evaluate((x) => window.app.lessons.open(x, 1), id);
    await page.waitForTimeout(120);
    wrong.push(...await page.evaluate((x) => {
      const card = document.querySelector('.card')!;
      const edge = card.getBoundingClientRect();
      const lost = [...card.querySelectorAll('h2, .why, .aim, .main')].filter((el) => { const b = el.getBoundingClientRect(); return b.top < edge.top || b.bottom > edge.bottom; });
      const glows = [...document.querySelectorAll('[data-control], [data-pages]')].some((el) => el.getClientRects().length > 0 && getComputedStyle(el).animationName === 'glow');
      return [...lost.map((el) => `${x}: "${el.textContent}" does not fit in the card`), ...glows === (card.querySelector('.opened') !== null) ? [] : [`${x}: the card and the desk do not agree about what is new`]];
    }, id));
    await page.evaluate(() => { void window.app.lessons.start(); });
    await page.waitForFunction(() => window.app.lessons.stage?.ready || window.app.lessons.stage?.problem, null, { timeout: 20_000 });
    await page.waitForTimeout(250);
    wrong.push(...await page.evaluate((x) => {
      const { stage, drill } = window.app.lessons;
      const step = drill!.steps[stage!.step]!;
      const ids = typeof step.on === 'function' ? step.on(stage!) : step.on ?? [];
      const hidden = ids.filter((c) => {
        // The names of the pad pages are in a drop-down here, and that has to light up in their place.
        const page = /^(\d)\.page-/.exec(c);
        const el = document.querySelector(page ? `[data-pages="${page[1]}"]` : `[data-control="${CSS.escape(c)}"]`);
        if (!el || getComputedStyle(el).animationName !== 'glow') return true;
        const box = el.getBoundingClientRect();
        return !el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
      });
      const wide = [...document.querySelectorAll('.card h2, .card button, .press, .brief p')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible').map((el) => el.textContent);
      return [...hidden.map((c) => `${x}: ${c} does not glow in sight`), ...wide.map((t) => `${x}: "${t}" is cut off`)];
    }, id));
  }
  expect(wrong).toEqual([]);
  await page.evaluate(() => window.app.home());
});

test('E5 at 1280x720 every level and gig on the map can be read in full, also beside its star bars', async () => {
  const { page } = run;
  await page.evaluate(() => window.app.home());
  const lines = page.locator('.level strong, .level small');
  await expect(page.locator('.level-stars')).toHaveCount(12);
  await expect(lines).toHaveCount(32);
  expect(await lines.evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent))).toEqual([]);
});

test('E5 at 1280x720 and on his own laptop the songs of a list can be told apart, and the next drill shows all songs again', async () => {
  const { page } = run;
  const cutOff = () => page.locator('.song .c-title, .song .c-artist, .song .c-genre').evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
  await page.evaluate(async () => { const { app } = window; await app.openDesk('full'); const list = app.library.addList('Warm-up', 'list'); app.library.addToList(list.id, [...app.library.tracks.keys()].slice(0, 5)); app.desk.browse({ list: list.id }); });
  await page.locator('[data-control="plan-open"]').click();
  expect(await page.locator('.song').count()).toBeGreaterThan(3);
  expect(await cutOff()).toEqual([]);
  await page.locator('[data-control="plan-open"]').click();
  for (const [width, height] of [[1280, 720], [1536, 816]] as const) for (const list of [true, false]) {
    await page.setViewportSize({ width, height });
    await page.evaluate((x) => { const { desk, library } = window.app; desk.browse({ list: x ? library.lists[0]!.id : null, sort: x ? 'order' : 'key', selected: [...library.tracks.keys()][1]! }); }, list);
    await expect(page.locator('.song')).not.toHaveCount(0);
    expect(await cutOff(), `${width}, ${list ? 'a list' : 'all songs'}`).toEqual([]);
    expect((await page.locator('.song-head').boundingBox())!.height).toBeLessThan(30);
  }
  await page.evaluate(() => { const { desk, library, lessons } = window.app; desk.browse({ list: library.lists[0]!.id, search: 'a' }); window.app.home(); lessons.open('1.3', 1); });
  await expect(page.locator('.song-tools .count').first()).toHaveText('12 songs');
});
