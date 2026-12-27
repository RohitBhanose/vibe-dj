import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@playwright/test';
import { drive } from './driver';
import { expect, launch, shot } from './harness';

const FIRST_STAGE = ['1.1', '1.2', '1.3', '2.1', '2.2', '2.3', '3.1', '3.2', '3.3'];

test('E3 a gig is recorded, replayed from two bars before a mark, saved as WAV and MP3, and lights the next venue', async () => {
  test.setTimeout(200_000);
  const { app, page, dataDir, errors } = await launch({ at: 'map' });
  await page.evaluate((ids) => {
    const a = window.app;
    a.saveProgress({ ...a.progress, drills: Object.fromEntries(ids.map((id) => [id, { stars: 2, tries: 1, lastPlayed: 1 }])) });
  }, FIRST_STAGE);
  await expect(page.getByRole('button', { name: /^Bedroom session/ })).toBeEnabled();
  const party = page.getByRole('region', { name: 'House party' });
  await expect(party).not.toHaveClass(/open/);
  await expect(party.getByRole('button', { name: /Own the mixer/ })).toBeDisabled();

  // The same night, shortened to a minute and a half. The bots play it at full length.
  await page.evaluate(() => { const { lessons } = window.app; void lessons.openGig(lessons.gigById('gig-1')!, 1.65); });
  await expect(page.locator('.card.gig')).toContainText('Starts with your first beat');
  await page.evaluate(drive, { songs: ['front-row-baraat', 'glass-garden', 'last-local', 'lift-the-lights'], beats: 10, between: 9 });
  await expect(page.locator('.gig-end')).toHaveClass(/won/, { timeout: 60_000 });
  await shot(page, '05-replay');

  const saved = await page.evaluate(() => { const r = window.app.recordings.at(-1)!; return { ...r, passed: window.app.progress.gigs['gig-1']?.passed }; });
  expect(saved.passed).toBe(true);
  expect(saved.timeline.transitions.length).toBeGreaterThanOrEqual(3);
  // The recording itself: long enough, and loud in every ten seconds of it.
  const loudness = await page.evaluate(async (id) => {
    const buffer = await window.app.ctx.decodeAudioData(await (await fetch(`/recording/${id}`)).arrayBuffer());
    const data = buffer.getChannelData(0);
    const size = 10 * buffer.sampleRate;
    return Array.from({ length: Math.floor(data.length / size) }, (_, i) => { let sum = 0; for (let k = i * size; k < (i + 1) * size; k += 7) sum += data[k]! ** 2; return Math.sqrt((sum * 7) / size); });
  }, saved.id);
  expect(loudness.length).toBeGreaterThanOrEqual(9);
  expect(Math.min(...loudness)).toBeGreaterThan(0.03);

  // A click on a mark plays from two bars earlier.
  const moment = saved.timeline.moments[0]!;
  await page.locator('.moments button').first().click();
  await page.waitForTimeout(400);
  const at = await page.evaluate(() => document.querySelector('audio')!.currentTime);
  expect(at).toBeGreaterThan(moment.time - 2 * saved.timeline.barSeconds);
  expect(at).toBeLessThan(moment.time - 2 * saved.timeline.barSeconds + 1.5);

  await page.getByRole('button', { name: 'To the map' }).click();
  await expect(party).toHaveClass(/open/);
  await expect(party.getByRole('button', { name: /Own the mixer/ })).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.app.progress.lit)).toContain(2);
  await page.waitForTimeout(400);
  expect(errors).toEqual([]);
  await app.close();

  const again = await launch({ dataDir, at: 'map' });
  await expect(again.page.getByRole('region', { name: 'House party' })).toHaveClass(/open/);
  await again.page.getByRole('button', { name: 'Recordings' }).click();
  await expect(again.page.locator('.recording')).toHaveCount(1);
  // Both files hold the whole night and can be played by anything else.
  for (const format of ['WAV', 'MP3']) {
    const file = join(dataDir, `my-night.${format.toLowerCase()}`);
    await again.app.evaluate((_, path) => { process.env.VIBE_DJ_DIALOG = path; }, file);
    await again.page.getByRole('button', { name: `Save as ${format}` }).click();
    await expect(again.page.getByRole('status')).toContainText(`Saved to ${file}`, { timeout: 60_000 });
    const heard = await again.page.evaluate(async (base64) => {
      const buffer = await window.app.ctx.decodeAudioData(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer);
      const data = buffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < data.length; i += 7) sum += data[i]! ** 2;
      return { seconds: buffer.duration, loudness: Math.sqrt((sum * 7) / data.length) };
    }, readFileSync(file).toString('base64'));
    expect(Math.abs(heard.seconds - saved.duration), format).toBeLessThan(0.5);
    expect(heard.loudness, format).toBeGreaterThan(0.05);
  }
  await again.page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(again.page.locator('.recording')).toHaveCount(1);
  await again.page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(again.page.locator('.recording')).toHaveCount(0);
  expect(existsSync(join(dataDir, 'recordings', `${saved.id}.wav`))).toBe(false);
  expect(again.errors).toEqual([]);
  await again.app.close();
});
