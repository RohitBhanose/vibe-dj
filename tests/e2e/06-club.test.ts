import { test } from '@playwright/test';
import { expect, launch, shot } from './harness';
import { Player } from './player';

test('D1 scratching with a real mouse on the wheel and N on the keyboard passes scribble and chirp, and is heard', async () => {
  test.setTimeout(120_000);
  const { app, page, errors } = await launch({ at: 'map' });
  const p = new Player(page);
  await page.evaluate(() => { window.app.saveSettings({ openAll: true }); });
  await page.getByRole('button', { name: /^9 Scratch/ }).click();
  await expect(page.getByRole('dialog', { name: 'Scratch' })).toContainText('side quest');
  await page.getByRole('button', { name: 'Scribble at 1 star' }).click();
  await p.button('Start');
  await p.step('Press the middle of the right record');

  const wheel = (await p.control('2.jog').boundingBox())!;
  const [x, y] = [wheel.x + wheel.width / 2, wheel.y + wheel.height * 0.24];
  /** Rubs the record from side to side, `ms` in each direction, and tells what to do at each turn. */
  const rub = async (ms: number, reach: number, done: () => Promise<boolean>, turn?: (near: boolean) => Promise<void>): Promise<void> => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    let way = 1;
    const start = Date.now();
    for (let leg = 0; leg < 60; leg++) {
      const end = start + (leg + 1) * ms;
      let shut = true;
      for (;;) {
        const left = end - Date.now();
        if (left <= 0) break;
        const part = 1 - left / ms;
        if (turn && shut && part > 0.3) { shut = false; await turn(false); }
        if (turn && !shut && part > 0.72) { shut = true; await turn(true); }
        await page.mouse.move(x + way * reach * (2 * part - 1), y);
      }
      way = -way;
      if (leg % 4 === 3 && await done()) break;
    }
    await page.mouse.up();
  };
  const finished = (): Promise<boolean> => page.evaluate(() => Boolean(window.app.lessons.stage?.result));
  await page.evaluate(() => {
    const w = window as unknown as { loudest: number };
    w.loudest = 0;
    window.app.engine.on('meter', (m) => { if (window.app.engine.decks[1].mode === 'scratch') w.loudest = Math.max(w.loudest, m.peaks[1]); });
  });
  await rub(130, 16, finished);
  await p.won();
  await shot(page, '06-scribble');
  expect(await page.evaluate(() => (window as unknown as { loudest: number }).loudest)).toBeGreaterThan(0.1);

  await page.evaluate(() => window.app.lessons.open('9.4', 1));
  await p.button('Start');
  await p.step('Press the middle of the right record');
  await page.keyboard.down('n');
  await rub(420, 34, finished, async (near) => { if (near) await page.keyboard.down('n'); else await page.keyboard.up('n'); });
  await page.keyboard.up('n');
  await p.won();
  await shot(page, '06-chirp');
  expect(errors).toEqual([]);
  await app.close();
});
