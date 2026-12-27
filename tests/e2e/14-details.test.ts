import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { PARTS } from '@/desk/plan';
import { formatTime } from '@/shared/music';
import { launch, openDesk, prepared, ROOT, shot, type Running } from './harness';
import { Player } from './player';

let run: Running;
test.beforeAll(async () => { run = await launch(); await prepared(run.page); });
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

/** Picks a song in the list and presses Load, both with the mouse. */
async function onDeck(n: 1 | 2, id: string): Promise<void> {
  const { page } = run;
  await page.locator(`.song[data-track="${id}"] .c-title`).click();
  await new Player(page).click(`${n}.load`);
  await expect.poll(() => page.evaluate((d) => window.app.engine.decks[d]!.track?.id, n - 1)).toBe(id);
}

const position = (deck: 0 | 1): Promise<number> => run.page.evaluate((d) => window.app.engine.position(d as 0 | 1), deck);
/** Where a playing deck stands against the audio clock. It only changes when the deck jumps. */
const ahead = (): Promise<number> => run.page.evaluate(() => window.app.engine.position(0) - window.app.engine.now());

test('C1 the song overview jumps where he clicks, and moves with the arrow keys', async () => {
  const { page } = run;
  const p = new Player(page);
  for (const [n, id] of [[1, 'practice-glass-garden'], [2, 'practice-last-local']] as const) {
    const deck = n === 1 ? 0 : 1;
    const other = n === 1 ? 1 : 0;
    await onDeck(n, id);
    const overview = p.control(`${n}.overview`);
    const box = (await overview.boundingBox())!;
    const duration = await page.evaluate((d) => window.app.engine.decks[d]!.track!.duration, deck);
    const click = (x: number): Promise<void> => page.mouse.click(x, box.y + box.height / 2);
    const rest = await page.evaluate((d) => [window.app.engine.crossfader, window.app.engine.position(d as 0 | 1)], other);
    for (const share of [0.75, 0.25, 0.5]) {
      await click(box.x + box.width * share);
      // Within two pixels of the picture.
      await expect.poll(async () => Math.abs(await position(deck) - share * duration), { message: `deck ${n} at ${share}` }).toBeLessThan((2 * duration) / box.width);
    }
    await overview.focus();
    await expect(overview).toBeFocused();
    let at = await position(deck);
    for (const [key, by] of [['ArrowRight', 5], ['ArrowRight', 5], ['ArrowLeft', -5], ['ArrowLeft', -5], ['ArrowLeft', -5]] as const) {
      await page.keyboard.press(key);
      at += by;
      await expect.poll(() => position(deck), { message: `deck ${n} ${key}` }).toBeCloseTo(at, 2);
    }
    const words = `${formatTime(Math.floor(await position(deck)))} of ${formatTime(Math.floor(duration))}`;
    await expect(overview, 'what a screen reader says').toHaveAttribute('aria-valuetext', words);
    // Neither end of the song can be passed.
    await click(box.x + 1); await overview.focus(); await page.keyboard.press('ArrowLeft');
    await expect.poll(() => position(deck), { message: `deck ${n} at the start` }).toBeCloseTo(0, 3);
    await click(box.x + box.width - 1); await overview.focus(); await page.keyboard.press('ArrowRight');
    await expect.poll(() => position(deck), { message: `deck ${n} at the end` }).toBeCloseTo(duration, 3);
    expect(await page.evaluate((d) => [window.app.engine.crossfader, window.app.engine.position(d as 0 | 1)], other)).toEqual(rest);
    await click(box.x + 1);
  }

  // While the song plays, Quantize keeps the beat where it is: the jump stays in phase and lands within half a beat of the place asked for.
  await p.click('1.play');
  await expect.poll(() => page.evaluate(() => window.app.engine.decks[0]!.playing)).toBe(true);
  const box = (await p.control('1.overview').boundingBox())!;
  const duration = await page.evaluate(() => window.app.engine.decks[0]!.track!.duration);
  const beat = await page.evaluate(() => 60 / window.app.engine.bpm(0)!);
  /** Where in its beat the deck is, against the audio clock. */
  const phase = (): Promise<number> => page.evaluate(() => { const { engine } = window.app; const x = engine.beat(0)! - (engine.now() * engine.bpm(0)!) / 60; return x - Math.floor(x); });
  const inPhase = await phase();
  const kept = async (): Promise<number> => { const d = Math.abs(await phase() - inPhase); return Math.min(d, 1 - d); };
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => Math.abs(await position(0) - duration / 2)).toBeLessThan(beat / 2 + 1);
  await p.control('1.overview').focus();
  for (const [key, by] of [['ArrowRight', 5], ['ArrowLeft', -5]] as const) {
    const before = await ahead();
    await page.keyboard.press(key);
    await expect.poll(async () => Math.abs(await ahead() - before - by), { message: `${key} while playing` }).toBeLessThan(beat / 2 + 0.05);
    expect(await kept(), `${key} stays in phase`).toBeLessThan(0.02);
  }
  expect(await page.evaluate(() => window.app.engine.decks[0]!.playing)).toBe(true);
  await page.evaluate(() => { window.app.engine.stop(0); window.app.engine.stop(1); });
});

test('C1 each "Add" under a part of the set list works by mouse click and by keyboard', async () => {
  const { page } = run;
  const p = new Player(page);
  // The first eight rows. The list only draws the rows near the ones in sight.
  await page.locator('[data-control="tracks"]').evaluate((el) => { el.scrollTop = 0; });
  await expect(page.locator('.song').first()).toHaveAttribute('data-track', await page.evaluate(() => { const { desk, library } = window.app; const { list, search, sort, down } = desk.browser; return library.view(list, search, sort, down)[0]!.id; }));
  const ids = await page.locator('.song').evaluateAll((rows) => rows.slice(0, 8).map((el) => (el as HTMLElement).dataset.track!));
  expect(ids).toHaveLength(8);
  const planned = (): Promise<unknown> => page.evaluate(() => window.app.desk.settings.plan);
  const select = async (id: string): Promise<void> => {
    await page.locator(`.song[data-track="${id}"] .c-title`).click();
    await expect.poll(() => page.evaluate(() => window.app.desk.browser.selected)).toBe(id);
  };
  await p.click('plan-open');
  const want: Record<(typeof PARTS)[number], string[]> = { opening: [], rise: [], peak: [], close: [] };
  expect(await planned()).toEqual(want);
  for (const [i, part] of PARTS.entries()) {
    const add = p.control(`plan-${part}`);
    const [byMouse, byKey] = [ids[2 * i]!, ids[2 * i + 1]!];
    await select(byMouse);
    await add.click();
    want[part].push(byMouse);
    await expect.poll(planned, { message: `${part} by mouse` }).toEqual(want);
    await select(byKey);
    await add.focus();
    await expect(add).toBeFocused();
    await page.keyboard.press('Enter');
    want[part].push(byKey);
    await expect.poll(planned, { message: `${part} by keyboard` }).toEqual(want);
    // And he sees both under that part.
    const titles = await page.evaluate((x) => x.map((id) => window.app.library.get(id)!.title), want[part]);
    await expect(page.locator('[data-control="plan"] section').nth(i).locator('li > button:first-child')).toContainText(titles);
    await expect(page.locator('[data-control="plan"] section').nth(i).locator('li')).toHaveCount(2);
  }
  await shot(page, 'plan-four-parts');
  await p.click('plan-open');
  await expect(page.locator('[data-control="plan"]')).toHaveCount(0);
});

test('C2 Space taps along in a tap drill: a tap on the one counts, and a tap off the beat is a slip', async () => {
  const { page } = run;
  await page.evaluate(() => window.app.saveSettings({ openAll: true, latency: {} }));
  await page.evaluate(() => window.app.lessons.open('2.1', 1));
  // The tuning he opens belongs to this drill and does not cover the card of the next one.
  await page.getByRole('button', { name: 'First, tune the tapping' }).click();
  await expect(page.getByRole('button', { name: 'Play the clicks' })).toBeVisible();
  await page.evaluate(() => window.app.lessons.open('1.2', 1));
  await expect(page.locator('.card.brief h2')).toHaveText('Set your start point');
  await page.evaluate(() => window.app.saveSettings({ latency: { [window.app.latencyKey]: 20 } }));
  await page.evaluate(() => window.app.lessons.open('2.1', 1));
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForFunction(() => window.app.lessons.stage?.ready || window.app.lessons.stage?.problem, null, { timeout: 20_000 });
  expect(await page.evaluate(() => window.app.lessons.stage!.problem)).toBeFalsy();
  await expect.poll(() => page.evaluate(() => window.app.engine.decks[0]!.playing)).toBe(true);

  const state = (): Promise<{ count: number; misses: number; text: string }> => page.evaluate(() => { const s = window.app.lessons.stage!; return { count: s.count, misses: s.misses, text: s.line?.text ?? '' }; });
  /** Presses Space so that what he hears at that moment is `into` beats after the next one of a bar. */
  const tap = async (into: number): Promise<void> => {
    const when = await page.evaluate((x) => {
      const { engine, latency } = window.app;
      const now = engine.now();
      const heard = engine.beat(0, now - latency)!;
      const size = engine.grid(0)!.beatsPerBar;
      const beat = Math.ceil((heard + 1 - x) / size) * size + x;
      return now + ((beat - heard) * 60) / engine.bpm(0)!;
    }, into);
    await page.waitForFunction((t) => window.app.engine.now() >= t - 0.008, when, { polling: 2 });
    await page.keyboard.press('Space');
  };

  // A busy machine can deliver one key late, so he gets a few bars to land one, as he does in the drill.
  for (let i = 0; i < 4 && (await state()).count === 0; i++) await tap(0);
  const hit = await state();
  console.log(`tap on the one: ${hit.text} (${hit.count} counted, ${hit.misses} slips)`);
  expect(hit.count).toBeGreaterThanOrEqual(1);
  expect(hit.text).toMatch(/^(Right on the sam\.|On the one, \d+ ms (late|early)\.)$/);
  await expect(page.locator('.card .lamps i.on')).toHaveCount(hit.count);

  // Half way between the one and the two.
  await tap(0.5);
  const slip = await state();
  console.log(`tap off the beat: ${slip.text}`);
  expect(slip.misses).toBe(hit.misses + 1);
  expect(slip.count).toBe(hit.count);
  expect(slip.text).toMatch(/too (late|early)|The one is the beat/);
  await expect(page.locator('.card .slips')).toHaveText(`Slips: ${slip.misses} of 6`);
  await expect(page.locator('.card .lamps i.on')).toHaveCount(hit.count);
  expect(await page.evaluate(() => window.app.lessons.phase)).toBe('running');
  await shot(page, 'tap-drill-slip');
  await page.evaluate(() => window.app.home());
});

test('A4 Shift-click on a hot cue pad clears it, and a plain click on a filled pad jumps there', async () => {
  const { page } = run;
  const p = new Player(page);
  await page.evaluate(() => window.app.home());
  await openDesk(page);
  await onDeck(1, 'practice-glass-garden');
  await page.evaluate(() => { for (let i = 0; i < 8; i++) window.app.engine.deleteHotCue(0, i); });
  const cues = (): Promise<(number | null)[]> => page.evaluate(() => window.app.engine.decks[0]!.hotCues.slice(0, 2).map((c) => c?.time ?? null));
  const seek = (seconds: number): Promise<void> => page.evaluate((s) => window.app.engine.seek(0, s), seconds);
  const playing = (): Promise<boolean> => page.evaluate(() => window.app.engine.decks[0]!.playing);
  const beat = await page.evaluate(() => 60 / window.app.engine.bpm(0)!);
  const [one, two] = [p.control('1.pad1'), p.control('1.pad2')];

  await seek(20); await one.click();
  await seek(40); await two.click();
  const [first, second] = await cues() as [number, number];
  expect(Math.abs(first - 20)).toBeLessThan(beat);
  expect(Math.abs(second - 40)).toBeLessThan(beat);
  await expect(one).toHaveClass(/filled/);

  // Stopped: the pad plays from its place while held, and leaves the deck there.
  await seek(60);
  await one.click();
  await expect.poll(() => position(0)).toBeCloseTo(first, 2);
  expect(await playing()).toBe(false);

  // Playing: it jumps there and goes on.
  await p.click('1.play');
  await expect.poll(playing).toBe(true);
  await two.click();
  await expect.poll(async () => Math.abs(await position(0) - second)).toBeLessThan(beat / 2 + 1);
  expect(await playing()).toBe(true);

  const before = await ahead();
  await one.click({ modifiers: ['Shift'] });
  await expect.poll(cues).toEqual([null, second]);
  await expect(one).not.toHaveClass(/filled/);
  await expect(one).toHaveAttribute('aria-label', 'Pad 1: 1 Set');
  // Clearing is not jumping.
  expect(Math.abs(await ahead() - before)).toBeLessThan(0.05);
  expect(await playing()).toBe(true);
  // Shift-click on the empty pad sets nothing.
  await one.click({ modifiers: ['Shift'] });
  expect(await cues()).toEqual([null, second]);
  await page.evaluate(() => { window.app.engine.stop(0); window.app.engine.deleteHotCue(0, 1); });
});

/** A short song as a WAV file: a kick on every beat, a hat between them, a bass note and a chord. */
function song(path: string, bpm: number, beats: number): void {
  const rate = 22050;
  const total = Math.round((beats * 60 * rate) / bpm + 0.2 * rate);
  const pcm = Buffer.alloc(44 + total * 2);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + total * 2, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(rate, 24); pcm.writeUInt32LE(rate * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(total * 2, 40);
  let noise = 1;
  for (let i = 0; i < total; i++) {
    const at = ((i / rate - 0.1) * bpm) / 60;
    const n = Math.floor(at), t = ((at - n) * 60) / bpm;
    noise = (noise * 16807) % 2147483647;
    const half = Math.max(0, t - 30 / bpm);
    let x = n < 0 ? 0 : 0.5 * Math.exp(-t * 14) * Math.sin(2 * Math.PI * (50 * t + 6 * (1 - Math.exp(-t * 30))));
    if (half > 0) x += 0.12 * (noise / 1073741824 - 1) * Math.exp(-half * 40);
    if (n >= 0) x += 0.12 * Math.sin((2 * Math.PI * 110 * i) / rate) + 0.08 * Math.sin((2 * Math.PI * 277 * i) / rate) + 0.08 * Math.sin((2 * Math.PI * 330 * i) / rate);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32000), 44 + i * 2);
  }
  writeFileSync(path, pcm);
}

test('B5 without the separator, "Make stems" gives a rough split with parts he can mute', async () => {
  test.setTimeout(180_000);
  const nowhere = mkdtempSync(join(ROOT, '.tmp/data/no-python-'));
  const file = join(mkdtempSync(join(ROOT, '.tmp/data/songs-')), 'Kite Season.wav');
  song(file, 120, 40);
  const bare = await launch({ env: { VIBE_DJ_PYTHON: nowhere, VIBE_DJ_DIALOG: file } });
  try {
    const { page } = bare;
    const p = new Player(page);
    await prepared(page);
    expect(await page.evaluate(() => window.app.loader.stems.engine.kind)).toBe('rough');

    await p.click('songs-add');
    await page.getByRole('button', { name: 'Choose files' }).click();
    await expect(page.locator('.result')).toHaveText('One song added.', { timeout: 60_000 });
    await page.getByRole('button', { name: 'Close' }).click();
    await page.locator('.song').filter({ hasText: 'Kite Season' }).locator('.c-title').click();
    const id = await page.evaluate(() => window.app.desk.browser.selected!);
    await page.waitForFunction((x) => Boolean(window.app.library.get(x)?.analysis) && !window.app.library.busy, id, { timeout: 30_000 });
    await p.click('1.load');
    await expect.poll(() => page.evaluate(() => window.app.engine.decks[0]!.track?.id)).toBe(id);
    expect(await page.evaluate(() => window.app.engine.decks[0]!.hasStems)).toBe(false);

    const details = page.getByRole('complementary', { name: 'Track details' });
    await details.getByRole('button', { name: 'Make stems', exact: true }).click();
    await expect.poll(() => page.evaluate((x) => window.app.loader.stems.ready[x], id), { timeout: 90_000 }).toBe('rough');
    await expect.poll(() => page.evaluate(() => window.app.stems.jobs.map((j) => `${j.state} ${j.note}`))).toEqual([]);
    await expect(details).toContainText('Stems ready, rough split.');
    // The stopped deck takes the parts by itself.
    await expect.poll(() => page.evaluate(() => window.app.engine.decks[0]!.hasStems), { timeout: 30_000 }).toBe(true);
    await expect(page.locator('.deck-1 .mark').filter({ hasText: 'Rough split' })).toBeVisible();
    for (const part of ['rough', 'vocal.wav', 'drums.wav', 'bass.wav', 'melody.wav']) expect(existsSync(join(bare.dataDir, 'stems', id, part)), part).toBe(true);

    const tab = p.control('1.page-stems');
    if (await tab.isVisible()) await tab.click(); else await page.getByLabel('Pad page of deck 1').selectOption('stems');
    const parts = (): Promise<Record<string, boolean>> => page.evaluate(() => ({ ...window.app.engine.decks[0]!.stems }));
    const loud = (): Promise<number> => page.evaluate(() => window.app.meter.peaks.at(-1)!);
    const all = { vocal: true, drums: true, bass: true, melody: true };
    expect(await parts()).toEqual(all);
    await p.click('1.play');
    await expect.poll(loud).toBeGreaterThan(0.05);
    const off = { ...all };
    for (const [i, part] of (['vocal', 'drums', 'bass', 'melody'] as const).entries()) {
      await p.click(`1.pad${i + 1}`);
      off[part] = false;
      await expect.poll(parts, { message: `${part} muted` }).toEqual(off);
    }
    // With all four parts off there is nothing left of the song, so the parts are what the deck plays.
    await expect.poll(loud).toBeLessThan(0.002);
    for (const i of [1, 2, 3, 4]) await p.click(`1.pad${i}`);
    await expect.poll(parts).toEqual(all);
    await expect.poll(loud).toBeGreaterThan(0.05);
    await shot(page, 'rough-split-deck');
    await page.evaluate(() => window.app.engine.stop(0));

    await page.evaluate(() => window.app.home());
    await p.button('Settings');
    await page.getByRole('button', { name: 'Songs and stems' }).click();
    await expect(page.getByText('Rough split. The stem separator is not installed.')).toBeVisible();
    await expect(page.getByText('1 song ready')).toBeVisible();
    await shot(page, 'rough-split-settings');
    expect(bare.errors).toEqual([]);
  } finally { await bare.app.close(); }
});
