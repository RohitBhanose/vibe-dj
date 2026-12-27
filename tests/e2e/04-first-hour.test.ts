import { test } from '@playwright/test';
import { expect, launch, prepared, shot } from './harness';
import { Player } from './player';

/** 1.1 with the mouse. */
async function pressPlay(p: Player): Promise<void> {
  await p.step('Press Play on deck 1');
  await p.click('1.play');
  await p.step('Press Cue');
  await p.click('1.cue');
  await p.step('Pick another song');
  await p.page.locator('.song').filter({ hasText: 'Front Row Baraat' }).click();
  await p.click('2.load');
  await p.step('Press Play on deck 2');
  await p.click('2.play');
  await p.step('Slide the crossfader');
  await p.crossfade(1);
}

/** 1.2 with the keyboard: Alt+1 is Play and Alt+2 is Cue on deck 1. */
async function startPoint(p: Player, times: number): Promise<void> {
  const { keyboard } = p.page;
  for (let i = 0; i < times; i++) {
    await p.step('Press Play and find');
    await keyboard.press('Alt+1');
    await p.page.waitForTimeout(1500 + i * 700);
    await keyboard.press('Alt+1');
    await p.step('Press Cue. Now this spot');
    await keyboard.press('Alt+2');
    await p.step('Press Play and listen');
    await keyboard.press('Alt+1');
    await p.page.waitForTimeout(1300);
    await keyboard.press('Alt+2');
  }
}

/** 1.3, back and forth, by mouse or by keyboard. */
async function handover(p: Player, keys = false): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const to = i % 2 === 0 ? 1 : 0;
    if (i === 0) await p.step('Press Play on the deck');
    if (i === 0) await (keys ? p.page.keyboard.press('Alt+7') : p.click('2.play'));
    await p.step('Slide the crossfader');
    await (keys ? p.page.keyboard.press(to === 1 ? 'Alt+ArrowRight' : 'Alt+ArrowLeft') : p.crossfade(to));
    await expect(p.page.locator('.lamps')).toHaveAttribute('aria-label', `${i + 1} of 4 done`, { timeout: 8000 }).catch(async (e) => { if (i < 3) throw e; });
  }
}

test('E1 first launch to the end of level 1, with mouse and keyboard only', async () => {
  test.setTimeout(240_000);
  const { app, page, dataDir, errors } = await launch({ seeded: false, at: 'map' });
  const p = new Player(page);
  // He does not have to wait until all songs are ready.
  await p.button('Make some sound');
  await expect(page.locator('.card.brief h2')).toHaveText('Press play');
  await p.button('Start');
  await pressPlay(p); await p.won();
  await shot(page, '04-first-drill-won');
  await p.button('Next: Set your start point'); await p.button('Start');
  await startPoint(p, 1); await p.won();
  await p.button('Next: The handover'); await p.button('Start');
  await handover(p); await p.won();

  await p.button(/^Next: Press play/); await p.button('Start');
  await pressPlay(p); await p.won();
  await p.button('Next: Set your start point'); await p.button('Start');
  await startPoint(p, 2); await p.won();
  await p.button('Next: The handover'); await p.button('Start');
  await handover(p, true); await p.won();
  await expect(page.locator('.opened')).toContainText('Level 2 is open');
  await expect(page.getByRole('button', { name: 'Next: Find the one' })).toBeVisible();

  // Back on the map, level 2 can be opened, and after a restart it still can.
  await p.button('Leave');
  await expect(page.getByRole('button', { name: /Count the beat/ })).toBeEnabled();
  await prepared(page);
  await page.evaluate(() => window.app.library.flush());
  expect(errors).toEqual([]);
  await app.close();
  const again = await launch({ dataDir, at: 'map' });
  await expect(again.page.getByRole('button', { name: /Count the beat/ })).toBeEnabled();
  await expect(again.page.getByRole('button', { name: /First blend/ })).toBeDisabled();
  await expect(again.page.getByRole('img', { name: '6 of 9 stars' })).toBeVisible();
  await again.app.close();
});
