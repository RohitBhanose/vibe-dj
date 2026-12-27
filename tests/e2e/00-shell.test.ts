import { expect, test } from '@playwright/test';
import { launch } from './harness';

test('the app opens, with no menu bar and no Node access in the page', async () => {
  const { app, page, errors } = await launch({ at: 'map' });
  await expect(page).toHaveTitle('VIBE DJ');
  expect(await app.evaluate(({ Menu }) => Menu.getApplicationMenu())).toBeNull();
  expect(await page.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe('undefined');
  expect(errors).toEqual([]);
  await app.close();
});
