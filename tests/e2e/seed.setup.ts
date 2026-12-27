import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, prepared, ROOT, SEED } from './harness';

test('first launch prepares the practice tracks, and the next start has them ready', async () => {
  rmSync(SEED, { recursive: true, force: true });
  // Every test keeps its own library, about 12 MB. Those of earlier runs are only in the way.
  const data = join(ROOT, '.tmp/data');
  if (existsSync(data)) for (const old of readdirSync(data).filter((n) => n.startsWith('run-'))) rmSync(join(data, old), { recursive: true, force: true });
  const { app, page, dataDir, errors } = await launch({ seeded: false, at: 'map' });
  await prepared(page);
  await page.evaluate(() => window.app.library.flush());
  const count = await page.evaluate(() => window.app.library.tracks.size);
  expect(count).toBe(12);
  expect(errors).toEqual([]);
  await app.close();
  cpSync(dataDir, SEED, { recursive: true });
});
