import { cpSync, rmSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { launch, prepared, SEED } from './harness';

test('first launch prepares the practice tracks, and the next start has them ready', async () => {
  rmSync(SEED, { recursive: true, force: true });
  const { app, page, dataDir, errors } = await launch({ seeded: false, at: 'map' });
  await prepared(page);
  await page.evaluate(() => window.app.library.flush());
  const count = await page.evaluate(() => window.app.library.tracks.size);
  expect(count).toBe(12);
  expect(errors).toEqual([]);
  await app.close();
  cpSync(dataDir, SEED, { recursive: true });
});
