import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test, type ElectronApplication, type Page } from '@playwright/test';
import { drive } from './driver';
import { expect, launch, prepared, ROOT, shot } from './harness';

/** What the next file dialog answers. */
const answer = (app: ElectronApplication, path: string): Promise<void> => app.evaluate((_, p) => { process.env.VIBE_DJ_DIALOG = p; }, path);
const settings = async (page: Page, tab: string): Promise<void> => {
  if (await page.getByRole('heading', { name: 'Settings', level: 1 }).count() === 0) await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: tab, exact: true }).click();
};
/** The loudest sample in a stretch of time, on the way to the room or to his earphones. */
const listen = (page: Page, where: 'room' | 'ear'): Promise<number> => page.evaluate(async (w) => {
  const { app } = window;
  const stream = app.graph.previewStream!;
  const tap = app.ctx.createAnalyser();
  tap.fftSize = 32768;
  const source = w === 'ear' ? app.ctx.createMediaStreamSource(stream.stream) : null;
  if (source) source.connect(tap);
  await new Promise((r) => { setTimeout(r, 900); });
  const data = new Float32Array(tap.fftSize);
  tap.getFloatTimeDomainData(data);
  source?.disconnect();
  return w === 'room' ? Math.max(...app.meter.peaks) : data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
}, where);

test('A5 Play still works when the sound device is pulled out, and the sound goes back when it returns', async () => {
  const { app, page, errors } = await launch({ at: 'map', args: ['--use-fake-device-for-media-stream'] });
  await page.getByRole('button', { name: 'Full desk' }).click();
  const device = await page.evaluate(async () => {
    const a = window.app;
    const id = (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === 'audiooutput' && !['default', 'communications'].includes(d.deviceId))!.deviceId;
    await a.saveSettings({ mainDevice: id });
    await a.desk.load(0, [...a.library.tracks.keys()][0]!, { force: true });
    return id;
  });
  const sink = (): Promise<string> => page.evaluate(() => (window.app.ctx as AudioContext & { sinkId: string }).sinkId);
  const place = (): Promise<number> => page.evaluate(() => window.app.engine.position(0));
  await expect.poll(sink).toBe(device);

  // Pulled out: Windows no longer lists it and its clock stands still.
  await page.evaluate(async (gone) => {
    const media = navigator.mediaDevices, real = media.enumerateDevices.bind(media);
    media.enumerateDevices = async () => (await real()).filter((d) => d.deviceId !== gone);
    Object.assign(window, { plugIn: () => { media.enumerateDevices = real; media.dispatchEvent(new Event('devicechange')); } });
    await window.app.ctx.suspend();
    media.dispatchEvent(new Event('devicechange'));
  }, device);
  await expect(page.getByText('The main output is not connected, so the sound goes to the default device.')).toBeVisible();
  await expect.poll(sink).toBe('');
  const start = await place();
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect.poll(place).toBeGreaterThan(start + 0.5);

  await page.evaluate(() => { (window as unknown as { plugIn(): void }).plugIn(); });
  await expect(page.getByText('Your sound device is connected again.')).toBeVisible();
  await expect.poll(sink).toBe(device);

  // A clock that stops without a word from Windows is started again as well.
  await page.evaluate(() => window.app.ctx.suspend());
  await expect.poll(() => page.evaluate(() => window.app.ctx.state), { timeout: 5000 }).toBe('running');
  const later = await place();
  await expect.poll(place).toBeGreaterThan(later + 0.5);
  expect(errors).toEqual([]);
  await app.close();
});

test('A5 the sound settings switch between Split, Speakers and two real devices, and the preview follows', async () => {
  const { app, page, dataDir, errors } = await launch({ at: 'map', args: ['--use-fake-device-for-media-stream'] });
  await settings(page, 'Sound');
  const state = (): Promise<{ output: string; saved: string; sink: string; preview: boolean; room: string; ear: string }> => page.evaluate(() => {
    const a = window.app;
    return { output: a.engine.output, saved: a.settings.output, sink: String((a.ctx as AudioContext & { sinkId: string }).sinkId), preview: a.outputs.previewRunning, room: a.settings.mainDevice, ear: a.settings.previewDevice };
  });
  expect(await state()).toMatchObject({ output: 'split', saved: 'split', preview: false });
  await page.getByRole('radio', { name: /^Speakers/ }).click();
  expect(await state()).toMatchObject({ output: 'speakers', saved: 'speakers' });
  // Without a preview there is nothing to try or to choose for it.
  await expect(page.getByText('Your earphones', { exact: true })).toHaveCount(0);

  await page.getByRole('radio', { name: /^Two outputs/ }).click();
  const room = page.getByLabel('The room plays on'), ear = page.getByLabel('Your earphones');
  const devices = await room.locator('option').evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  expect(devices.length).toBeGreaterThanOrEqual(2);
  await room.selectOption(devices[0]!);
  await ear.selectOption(devices[1]!);
  await expect.poll(async () => { const s = await state(); return { ...s }; }).toMatchObject({ output: 'two', saved: 'two', sink: devices[0], preview: true, room: devices[0], ear: devices[1] });
  // The button beside the earphones is heard in the earphones and not in the room.
  await page.getByRole('button', { name: 'Try it' }).nth(1).click();
  expect(await listen(page, 'ear')).toBeGreaterThan(0.05);
  await shot(page, '08-sound');

  await page.getByRole('group', { name: 'Crossfader curve' }).getByRole('button', { name: 'Scratch' }).click();
  expect(await page.evaluate(() => window.app.engine.curve)).toBe('scratch');
  await expect.poll(() => page.evaluate(async () => (await window.app.bridge.call('boot')).settings.previewDevice)).toBe(devices[1]);
  expect(errors).toEqual([]);
  await app.close();

  // The choice is still there the next day, and a device that is gone is said, not hidden.
  const again = await launch({ dataDir, at: 'map' });
  await expect.poll(() => again.page.evaluate(() => window.app.outputs.problem)).toContain('not connected');
  await settings(again.page, 'Sound');
  await expect(again.page.getByLabel('Your earphones')).toHaveValue(devices[1]!);
  await expect(again.page.getByLabel('Your earphones').locator('option:checked')).toHaveText('Not connected');
  await again.page.getByRole('radio', { name: /^Split/ }).click();
  expect(await again.page.evaluate(() => window.app.engine.output)).toBe('split');
  await again.app.close();
});

test('the limiter waits for Gig 3, tapping can be tuned, and a pad takes a sound of his own', async () => {
  const { app, page, errors } = await launch({ at: 'map' });
  await settings(page, 'Sound');
  await expect(page.getByText('Limiter', { exact: true })).toHaveCount(0);
  await page.evaluate(() => { const a = window.app; a.saveProgress({ ...a.progress, gigs: { 'gig-3': { passed: true, score: 70, recordingId: null, at: 1 } } }); });
  await page.locator('.setting', { hasText: 'Limiter' }).getByRole('checkbox').check();
  expect(await page.evaluate(() => window.app.settings.limiter)).toBe(true);

  await page.getByRole('button', { name: 'Tune it' }).click();
  await expect(page.getByRole('dialog', { name: 'Tune the tapping' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button').last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await settings(page, 'Sampler');
  await expect(page.locator('.slots li')).toHaveCount(8);
  const length = (): Promise<number> => page.evaluate(() => window.app.graph.slots[2]?.length ?? 0);
  const ours = await length();
  await answer(app, join(ROOT, 'tests/fixtures/tagged.wav'));
  await page.getByRole('button', { name: 'Change pad 3' }).click();
  await expect(page.locator('.slots li').nth(2)).toContainText('tagged');
  await expect.poll(length).not.toBe(ours);
  await page.getByRole('button', { name: 'Play tagged' }).click();
  expect(await listen(page, 'room')).toBeGreaterThan(0.01);
  await page.getByRole('button', { name: 'Put Riser back' }).click();
  await expect.poll(length).toBe(ours);
  expect(errors).toEqual([]);
  await app.close();
});

test('E2 a backup brings everything back, a reset keeps songs and settings, and both make a copy first', async () => {
  const { app, page, dataDir, errors } = await launch({ at: 'map' });
  await prepared(page);
  const copies = (kind: string): string[] => readdirSync(join(dataDir, 'backup')).filter((f) => f.startsWith(kind));
  await page.evaluate(() => {
    const a = window.app;
    a.saveProgress({ ...a.progress, drills: { '1.1': { stars: 3, tries: 4, lastPlayed: 1 } } });
    a.library.addList('Sunday', 'list');
  });
  await settings(page, 'Progress and backup');
  const file = join(dataDir, 'mine.db');
  await answer(app, file);
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Save a backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved to' })).toBeVisible();
  expect(existsSync(file)).toBe(true);

  // "Leave it" leaves it. "Reset it" goes back to the first evening, and only the progress goes.
  await page.getByRole('button', { name: 'Reset progress' }).click();
  await page.getByRole('button', { name: 'Leave it' }).click();
  expect(await page.evaluate(() => window.app.progress.drills['1.1']?.stars)).toBe(3);
  await page.getByRole('button', { name: 'Reset progress' }).click();
  await page.getByRole('button', { name: 'Reset it' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'The map is dark again' })).toBeVisible();
  expect(await page.evaluate(() => [Object.keys(window.app.progress.drills).length, window.app.library.lists.some((l) => l.name === 'Sunday')])).toEqual([0, true]);
  expect(copies('before-reset-')).toHaveLength(1);

  // A file that is no backup changes nothing.
  await answer(app, join(ROOT, 'tests/fixtures/tagged.mp3'));
  await page.getByRole('button', { name: 'Restore' }).click();
  await page.getByRole('button', { name: 'Choose the file' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'not a VIBE DJ backup' })).toBeVisible();
  await answer(app, file);
  await page.getByRole('button', { name: 'Restore' }).click();
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Choose the file' }).click()]);
  await page.waitForFunction(() => Boolean(window.app));
  expect(await page.evaluate(() => window.app.progress.drills['1.1']?.stars)).toBe(3);
  expect(copies('before-restore-').length).toBeGreaterThanOrEqual(1);
  // The app still sounds after it started again in the same window.
  await page.getByRole('button', { name: 'Full desk' }).click();
  await page.evaluate(async () => { const { desk, engine } = window.app; await desk.load(0, 'practice-glass-garden', { force: true }); engine.seek(0, 30); engine.play(0); });
  expect(await listen(page, 'room')).toBeGreaterThan(0.05);
  expect(errors).toEqual([]);
  await app.close();
});

test('D1 "Open every level" opens all twelve levels and four gigs, and closes them again', async () => {
  const { app, page, errors } = await launch({ at: 'map' });
  const levels = page.locator('.place .level:not(.gig-row)'), gigs = page.locator('.place .gig-row');
  await expect(levels).toHaveCount(12);
  await expect(page.locator('.place .level:enabled')).toHaveCount(1);
  await settings(page, 'Progress and backup');
  await page.locator('.setting', { hasText: 'Open every level' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'To the map' }).click();
  await expect(page.locator('.place .level:enabled')).toHaveCount(16);
  await expect(gigs).toHaveCount(4);
  await settings(page, 'Progress and backup');
  await page.locator('.setting', { hasText: 'Open every level' }).getByRole('checkbox').uncheck();
  await page.getByRole('button', { name: 'To the map' }).click();
  await expect(page.locator('.place .level:enabled')).toHaveCount(1);
  expect(errors).toEqual([]);
  await app.close();
});

test('songs, stems and keys can be looked after from the settings', async () => {
  const { app, page, dataDir, errors } = await launch({ at: 'map' });
  await prepared(page);
  await settings(page, 'Songs and stems');
  await answer(app, join(ROOT, 'tests/fixtures/tagged.mp3'));
  await page.getByRole('button', { name: 'Add songs' }).click();
  await page.getByRole('button', { name: 'Choose files' }).click();
  await expect(page.getByText('One song added.')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.setting').filter({ has: page.getByText('Your songs', { exact: true }) })).toContainText('1 of your own');
  await page.evaluate(async () => {
    const own = [...window.app.library.tracks.values()].find((t) => !t.source.startsWith('practice:'))!;
    const part = new Uint8Array(400_000).fill(9);
    await window.app.bridge.call('storeRoughStems', own.id, { vocal: part, drums: part, bass: part, melody: part });
    await window.app.loader.refreshStems();
    window.app.changed();
  });
  await expect(page.locator('.setting').filter({ hasText: 'takes songs apart' }).or(page.locator('.setting').filter({ hasText: 'Rough split' }))).toContainText('1 song ready');
  const folder = join(dataDir, 'stems');
  const size = (): number => readdirSync(folder, { recursive: true }).reduce((sum, f) => sum + statSync(join(folder, String(f))).size, 0);
  expect(size()).toBeGreaterThan(0);
  await page.getByLabel('Space for stems').selectOption('50');
  expect(await page.evaluate(() => window.app.settings.stemCacheGb)).toBe(50);
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.getByRole('button', { name: 'Delete them' }).click();
  await expect(page.getByText('None made yet')).toBeVisible();

  // A key that is changed here works on the desk.
  await settings(page, 'Keys');
  await page.getByRole('button', { name: 'Play or pause, deck 1: Alt+1' }).click();
  await page.keyboard.press('Control+Shift+KeyP');
  await expect(page.getByRole('button', { name: 'Play or pause, deck 1: Ctrl+Shift+P' })).toBeVisible();
  await settings(page, 'MIDI controller');
  await expect(page.getByText('No real controller has been tested')).toBeVisible();
  await page.getByRole('button', { name: 'To the map' }).click();
  await page.getByRole('button', { name: 'Full desk' }).click();
  await page.evaluate(() => window.app.desk.load(0, 'practice-glass-garden', { force: true }));
  await page.keyboard.press('Alt+Digit1');
  expect(await page.evaluate(() => window.app.engine.decks[0].playing)).toBe(false);
  await page.keyboard.press('Control+Shift+KeyP');
  expect(await page.evaluate(() => window.app.engine.decks[0].playing)).toBe(true);
  expect(errors).toEqual([]);
  await app.close();
});

test('help explains words, mouse, keys and commands, and names the other program on one page only', async () => {
  const { app, page, errors } = await launch({ at: 'map' });
  const named = (): Promise<boolean> => page.evaluate(() => /virtual\s*dj/i.test(document.documentElement.outerHTML));
  expect(await named()).toBe(false);
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  const tab = (name: string): Promise<void> => page.getByRole('navigation', { name: 'Help' }).getByRole('button', { name, exact: true }).click();
  for (const word of ['sam', 'matra', 'laya']) await expect(page.locator('.entries em', { hasText: new RegExp(`^${word}$`) })).toBeVisible();
  expect(await named()).toBe(false);
  await tab('With the mouse'); await expect(page.getByText('Turns a knob.')).toBeVisible(); expect(await named()).toBe(false);
  await tab('Commands');
  await page.getByLabel('Search commands').fill('echo');
  await expect(page.locator('.commands li')).toHaveCount(await page.locator('.commands li', { hasText: /echo/i }).count());
  expect(await named()).toBe(false);
  await tab('Where to go from here');
  await expect(page.getByRole('heading', { name: 'Moving to VirtualDJ' })).toBeVisible();
  await tab('Keys'); expect(await named()).toBe(false);
  await expect(page.locator('tr', { hasText: 'Sync' })).toContainText('Alt+QAlt+U');
  await page.getByRole('button', { name: 'Change the keys' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await expect(page.getByText('Click a key, then press the one you want')).toBeVisible();
  await page.getByRole('button', { name: 'To the map' }).click();
  await expect(page.getByRole('button', { name: 'Full desk' })).toBeVisible();
  expect(errors).toEqual([]);
  await app.close();
});

test('E3 passing the last gig ends in the graduation page with the full recording', async () => {
  test.setTimeout(200_000);
  const { app, page, dataDir, errors } = await launch({ at: 'map' });
  await page.evaluate(() => window.app.saveSettings({ openAll: true }));
  // The same way out of the gig, on a night of one minute under the easy rules of the first one. The bots play the real hour with all six.
  await page.evaluate(() => {
    const { lessons } = window.app;
    const gig = lessons.gigById('gig-4')!;
    void lessons.openGig({ ...gig, faults: false, rules: lessons.gigById('gig-1')!.rules.slice(1) }, 1.1);
  });
  await page.evaluate(drive, { songs: ['front-row-baraat', 'glass-garden', 'last-local'], beats: 10, between: 9 });
  await expect(page.getByRole('heading', { name: 'You played the whole night' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.set li')).toHaveCount(3);
  await shot(page, '08-graduation');
  await answer(app, join(dataDir, 'night.mp3'));
  await page.getByRole('button', { name: 'Save as MP3' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved to' })).toBeVisible({ timeout: 30_000 });
  // One minute at 192 kbit/s and up is well over half a megabyte.
  expect(statSync(join(dataDir, 'night.mp3')).size).toBeGreaterThan(500_000);
  await page.getByRole('button', { name: 'Listen to your night' }).click();
  await expect(page.getByRole('heading', { name: 'What a night' })).toBeVisible();
  await expect(page.locator('.lane span')).toHaveCount(3);
  await page.getByRole('button', { name: 'To the map' }).click();
  expect(await page.evaluate(() => window.app.progress.graduated)).toBe(true);
  expect(errors).toEqual([]);
  await app.close();
});
