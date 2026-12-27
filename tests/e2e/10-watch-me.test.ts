import { test } from '@playwright/test';
import { expect, launch, shot } from './harness';

// Every demo passes on the silent engine in `tests/bots/demos.test.ts`. Here a few of each kind are watched on the real desk, in real time.
const SHOWN = [['1.2', 'buttons'], ['4.1', 'knobs and the crossfader'], ['9.1', 'a hand on the record']] as const;

for (const [id, kind] of SHOWN) test(`D4 "Watch me" shows ${kind} (${id}) with a ghost hand and words, passes, and hands over a fresh desk`, async () => {
  test.setTimeout(120_000);
  const { app, page, errors } = await launch({ at: 'map' });
  await page.evaluate((x) => { window.app.saveSettings({ openAll: true }); window.app.lessons.open(x, 1); }, id);
  await page.getByRole('button', { name: 'Watch me' }).click();
  await page.waitForFunction(() => Boolean(window.app.lessons.hands?.at));
  await expect(page.locator('.ghost')).toHaveCSS('opacity', '1');
  const places = new Set<string>(), words = new Set<string>(), off: string[] = [];
  let passed: boolean | null = null, checked = 0;
  await expect.poll(async () => {
    const seen = await page.evaluate(() => {
      const { lessons } = window.app;
      const hand = document.querySelector('.ghost');
      const box = hand?.getBoundingClientRect();
      const on = lessons.hands?.at ? document.querySelector(`[data-control="${CSS.escape(lessons.hands.at)}"]`)?.getBoundingClientRect() : null;
      const tip = box ? { x: box.left + 15, y: box.top + 4 } : null;
      return {
        phase: lessons.phase, at: lessons.hands?.at ?? null, caption: lessons.hands?.caption ?? '', passed: lessons.stage?.result?.passed ?? null,
        read: document.body.innerText.includes(lessons.hands?.caption ?? ''), pressed: lessons.hands?.pressed ?? false,
        near: !tip || !on ? null : Math.max(on.left - tip.x, tip.x - on.right, on.top - tip.y, tip.y - on.bottom),
      };
    });
    if (seen.at) places.add(seen.at);
    if (seen.caption && seen.read) words.add(seen.caption);
    if (seen.pressed && seen.near !== null) { checked++; if (seen.near > 12) off.push(`${seen.at} ${Math.round(seen.near)} px`); }
    passed ??= seen.passed;
    return seen.phase;
  }, { timeout: 90_000, intervals: [100] }).toBe('brief');
  expect(passed).toBe(true);
  expect(words.size).toBeGreaterThan(1);
  expect(places.size).toBeGreaterThan(0);
  expect(checked).toBeGreaterThan(0);
  expect(off, 'the finger is on the control it presses').toEqual([]);
  // His own turn: nothing the hands did is left behind, and the big button starts the drill.
  expect(await page.evaluate(() => ({ hands: window.app.lessons.hands, playing: window.app.engine.decks.map((d) => d.playing), drills: window.app.progress.drills }))).toEqual({ hands: null, playing: [false, false], drills: {} });
  await shot(page, `watched-${id}`);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForFunction(() => window.app.lessons.phase === 'running' && window.app.lessons.stage?.ready);
  expect(errors).toEqual([]);
  await app.close();
});

test('D4 a demo that gets nowhere gives the drill back instead of showing a still hand', async () => {
  const { app, page } = await launch({ at: 'map' });
  await page.evaluate(() => { window.app.saveSettings({ openAll: true }); window.app.lessons.open('1.2', 1); });
  await page.getByRole('button', { name: 'Watch me' }).click();
  await page.waitForFunction(() => Boolean(window.app.lessons.hands));
  await page.evaluate(() => { window.app.lessons.hands!.done = true; });
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => window.app.lessons.phase)).toBe('demo');
  await page.waitForFunction(() => window.app.lessons.phase === 'brief', null, { timeout: 12_000 });
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
  await app.close();
});
