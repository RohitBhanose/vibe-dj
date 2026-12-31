import { expect, test } from '@playwright/test';
import { launch, shot, type Running } from './harness';

let run: Running;
test.beforeAll(async () => { run = await launch({ at: 'map', size: [1280, 720] }); });
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

/** What the window itself says, not only the page. */
const full = (): Promise<boolean> => run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFullScreen());

test('the button in the top right corner fills the screen, and the button, F11 and Escape bring the window back', async () => {
  const { page } = run;
  const button = page.getByRole('button', { name: 'Full screen', exact: true });
  expect(await full()).toBe(false);
  await button.click();
  await expect.poll(full).toBe(true);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  // It stays that way from the map to the desk.
  await page.getByRole('button', { name: 'Full desk' }).click();
  await page.waitForSelector('main.desk');
  expect(await full()).toBe(true);
  await button.click();
  await expect.poll(full).toBe(false);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  for (const back of ['F11', 'Escape']) {
    await page.keyboard.press('F11');
    await expect.poll(full, { message: `before ${back}` }).toBe(true);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    // A real key press of the window, because the browser itself listens for Escape.
    await run.app.evaluate(({ BrowserWindow }, keyCode) => { for (const type of ['keyDown', 'keyUp'] as const) BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type, keyCode }); }, back);
    await expect.poll(full, { message: back }).toBe(false);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
  }
});

test('on every page the button is in the corner and covers nothing else that can be pressed', async () => {
  const { page } = run;
  for (const view of ['home', 'desk', 'help', 'settings', 'recordings', 'graduation', 'pairs'] as const) {
    await page.evaluate(async (name) => {
      const { app } = window;
      app.home();
      if (name === 'desk') await app.openDesk('full');
      else if (name === 'recordings') app.show({ name });
      else if (name !== 'home') app.open({ name });
    }, view);
    await page.waitForTimeout(250);
    const seen = await page.evaluate(() => {
      const mine = document.querySelector('.full-screen')!.getBoundingClientRect();
      const hit = [...document.querySelectorAll('button, input, select, a, h1, .clock')].filter((el) => {
        if (el.classList.contains('full-screen')) return false;
        const b = el.getBoundingClientRect();
        return b.width > 0 && b.left < mine.right && b.right > mine.left && b.top < mine.bottom && b.bottom > mine.top;
      });
      return { right: innerWidth - mine.right, top: mine.top, hit: hit.map((el) => el.textContent) };
    });
    expect(seen, view).toEqual({ right: 8, top: 7, hit: [] });
    if (view === 'home' || view === 'desk') await shot(page, `full-screen-${view}`);
  }
});
