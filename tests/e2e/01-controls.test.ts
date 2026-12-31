import { expect, test, type Page } from '@playwright/test';
import type { Control } from '@/desk/controls';
import { IN_EDITORS, launch, type Running } from './harness';

let run: Running;
test.beforeAll(async () => { run = await launch(); });
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

/** Everything a control could change, as text. */
const state = (page: Page): Promise<string> => page.evaluate(() => {
  const { desk, engine } = window.app;
  const decks = engine.decks.map((d) => ({ ...d, track: d.track?.id }));
  return JSON.stringify([decks, engine.crossfader, engine.master, engine.previewLevel, engine.curve, engine.output, engine.quantize, desk.padPage, desk.recording, desk.microphone, engine.sandbox, desk.loading, desk.panel, desk.planOpen, desk.settings.limiter, Math.round(engine.position(0) * 50), Math.round(engine.position(1) * 50)]);
});

async function reset(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const { desk, engine } = window.app;
    if (desk.recording) desk.toggleRecording();
    if (desk.microphone) desk.toggleMicrophone();
    // Everything back to a fresh desk, without composing songs again that are already loaded.
    desk.scripts.stopAll(); desk.releaseAll();
    if (engine.sandbox) engine.leaveSandbox();
    engine.setCrossfader(0.5); engine.setQuantize(true); desk.showAll();
    // A song that an earlier press sent on its way would arrive in the middle of the next check.
    while (desk.busy) await new Promise((r) => setTimeout(r, 20));
    for (const [deck, id] of [[0, 'practice-glass-garden'], [1, 'practice-last-local']] as const) {
      engine.resetDeck(deck); engine.stop(deck);
      if (engine.decks[deck].track?.id !== id) await desk.load(deck, id, { fresh: true, force: true });
      for (let i = 0; i < 8; i++) { engine.deleteHotCue(deck, i); engine.deleteSavedLoop(deck, i); }
      engine.setCue(deck, 0);
    }
    desk.setPadPage(0, 'hotcues'); desk.setPadPage(1, 'hotcues');
    engine.setOutput('split'); engine.setMaster(0.5); engine.setPreviewLevel(0.8); engine.setCurve('smooth');
    desk.closePanel(); desk.planOpen = false; desk.setLimiter(false);
    desk.browse({ selected: 'practice-paper-boats' });
    engine.seek(0, 20); engine.seek(1, 20);
  });
}

const controls = (page: Page): Promise<Pick<Control, 'id' | 'kind' | 'gear'>[]> =>
  page.evaluate(() => [...window.app.controls.map.values()].map(({ id, kind, gear }) => ({ id, kind, gear })));

test('C3 every control appears at exactly the level listed', async () => {
  const { page } = run;
  // The table of section 7, written out again so that a slip in the code cannot hide.
  const table: Record<number, string[]> = {
    1: ['load', 'play', 'cue', 'volume', 'crossfader', 'overview', 'tracks'], 2: ['waves', 'counter', 'pad1'], 3: ['sync'], 4: ['gain', 'high', 'mid', 'low', 'filter', 'master'],
    5: ['pfl', 'output', 'pitch', 'jog', 'nudge-', 'nudge+', 'keylock', 'range', 'preview'],
    6: ['loop', 'loophalf', 'loopdouble', 'loopin', 'loopout', 'pad2', 'pad8', 'page-beatjump', 'page-looproll', 'page-savedloops', 'quantize', 'stop', 'padpage'],
    7: ['fx-echo', 'fx-reverb', 'fx-flanger', 'fx-cut', 'fxamount', 'fxlength', 'echoout', 'backspin', 'brake'], 8: ['acapella', 'instrumental', 'page-stems', 'page-stemsfx', 'page-slicer', 'page-sampler'],
    9: ['vinyl', 'curve', 'slip'], 10: ['grid-open', 'list-add', 'filter-add', 'energy'], 11: ['page-custom', 'keys-open', 'midi-open'], 12: ['record', 'sandbox', 'mic', 'limiter', 'plan-open'],
  };
  await reset(page);
  // The beatgrid button is in the details of a song that lies on a deck.
  await page.evaluate(() => window.app.desk.browse({ selected: 'practice-glass-garden' }));
  for (let level = 1; level <= 12; level++) {
    await page.evaluate((n) => window.app.desk.setGear(n), level);
    await page.waitForSelector(`.desk[data-level="${level}"]`);
    const shown = new Set(await page.$$eval('[data-control]', (all) => all.map((e) => (e as HTMLElement).dataset.control!.replace(/^\d\./, ''))));
    for (const [at, names] of Object.entries(table)) for (const name of names) expect(shown.has(name), `${name} in level ${level}`).toBe(Number(at) <= level);
    expect(await page.locator('.deck-numbers .bpm').count() > 0, `BPM in level ${level}`).toBe(level >= 3);
    expect(await page.locator('.deck-numbers .key').count() > 0, `key in level ${level}`).toBe(level >= 3);
    expect(await page.locator('.channel .meter').count() > 0, `meters in level ${level}`).toBe(level >= 4);
    expect(await page.getByRole('complementary', { name: 'Track details' }).count() > 0, `track details in level ${level}`).toBe(level >= 10);
  }
});

test('C1 every button works by mouse and by keyboard', async () => {
  const { page } = run;
  for (const { id, kind } of (await controls(page)).filter((c) => (c.kind === 'button' || c.kind === 'hold') && !IN_EDITORS.test(c.id))) {
    for (const way of ['mouse', 'keyboard'] as const) {
      await reset(page);
      // Halfway through a song, so that everything has something to act on.
      await page.evaluate((control) => {
        const { engine } = window.app;
        const deck = control.startsWith('2') ? 1 : 0;
        if (control.endsWith('loopout')) { engine.loopIn(deck); engine.seek(deck, 24); }
        if (/backspin|brake|echoout|nudge|sandbox|stop/.test(control)) engine.play(deck);
        // Anywhere else Cue would set the cue point. On it, Cue plays for as long as it is held.
        if (control.endsWith('cue')) engine.seek(deck, engine.decks[deck].cue);
      }, id);
      const target = page.locator(`[data-control="${id}"]:visible`).first();
      const before = await state(page);
      if (way === 'mouse') { await target.hover(); await page.mouse.down(); } else { await target.focus(); await page.keyboard.down('Enter'); }
      await expect.poll(() => state(page), { message: `${id} by ${way}`, timeout: 4000 }).not.toBe(before);
      const held = await state(page);
      if (way === 'mouse') await page.mouse.up(); else await page.keyboard.up('Enter');
      if (kind === 'hold' && (id.endsWith('cue') || id.includes('nudge'))) await expect.poll(() => state(page), { message: `${id} let go by ${way}` }).not.toBe(held);
    }
  }
});

test('C1 every knob and fader follows drag, wheel, double click and arrow keys', async () => {
  const { page } = run;
  await reset(page);
  const value = (id: string): Promise<number> => page.evaluate((i) => window.app.controls.get(i).get(), id);
  for (const { id } of (await controls(page)).filter((c) => c.kind === 'slide')) {
    const target = page.locator(`[data-control="${id}"]`);
    const rest = await page.evaluate((i) => window.app.controls.get(i).rest, id);
    const box = (await target.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.evaluate((i) => window.app.controls.get(i).set(0.4), id);
    const start = await value(id);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 6, y - 14, { steps: 3 }); await page.mouse.up();
    const dragged = await value(id);
    expect(dragged, `${id} dragged`).not.toBeCloseTo(start, 3);
    await page.mouse.move(x, y); await page.mouse.wheel(0, -100);
    await expect.poll(() => value(id), { message: `${id} wheel` }).toBeGreaterThan(Math.min(dragged, 0.98));
    await target.dblclick({ position: { x: box.width / 2, y: box.height / 2 } });
    expect(await value(id), `${id} double click`).toBeCloseTo(rest, 2);
    await page.evaluate((i) => window.app.controls.get(i).set(0.5), id);
    const middle = await value(id);
    await target.focus(); await page.keyboard.press('ArrowUp');
    const up = await value(id);
    expect(up, `${id} arrow up`).toBeGreaterThan(middle);
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    expect(await value(id), `${id} arrow down`).toBeLessThan(up);
  }
});

test('faders jump to a click on the track, and Shift turns a knob finely', async () => {
  const { page } = run;
  await reset(page);
  const fader = page.locator('[data-control="1.volume"]');
  const box = (await fader.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.75);
  expect(await page.evaluate(() => window.app.engine.decks[0].volume)).toBeLessThan(0.35);
  const knob = (await page.locator('[data-control="1.low"]').boundingBox())!;
  const turn = async (shift: boolean): Promise<number> => {
    await page.evaluate(() => window.app.engine.setKnob(0, 'low', 0.2));
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.move(knob.x + 14, knob.y + 14); await page.mouse.down(); await page.mouse.move(knob.x + 14, knob.y - 16, { steps: 3 }); await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
    return page.evaluate(() => window.app.engine.decks[0].knobs.low - 0.2);
  };
  const [plain, fine] = [await turn(false), await turn(true)];
  expect(plain).toBeCloseTo(0.2, 1);
  expect(fine).toBeGreaterThan(0.01); expect(fine).toBeLessThan(plain / 3);
});

test('the jog wheel nudges at the rim, scratches in the middle with Vinyl on, and nudges with the wheel', async () => {
  const { page } = run;
  await reset(page);
  const box = (await page.locator('[data-control="1.jog"]').boundingBox())!;
  const [cx, cy, r] = [box.x + box.width / 2, box.y + box.height / 2, box.width / 2];
  const at = (radius: number, angle: number): [number, number] => [cx + Math.cos(angle) * r * radius, cy + Math.sin(angle) * r * radius];
  await page.evaluate(() => window.app.engine.play(0));
  await page.mouse.move(...at(0.93, 0)); await page.mouse.down();
  let bent = 0;
  for (let i = 1; i <= 8; i++) { await page.mouse.move(...at(0.93, i * 0.06)); bent = Math.max(bent, await page.evaluate(() => window.app.engine.decks[0].bend)); }
  await page.mouse.up();
  expect(bent).toBeGreaterThan(0.005);
  expect(await page.evaluate(() => window.app.engine.decks[0].bend)).toBe(0);
  await page.evaluate(() => window.app.engine.setVinyl(0, true));
  await page.mouse.move(...at(0.5, 0)); await page.mouse.down();
  expect(await page.evaluate(() => window.app.engine.decks[0].mode)).toBe('scratch');
  const speeds: number[] = [];
  for (let i = 1; i <= 10; i++) { await page.mouse.move(...at(0.5, -i * 0.12)); speeds.push(await page.evaluate(() => window.app.engine.speed(0))); }
  expect(Math.min(...speeds)).toBeLessThan(-0.05);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => [window.app.engine.decks[0].mode, window.app.engine.decks[0].playing])).toEqual(['normal', true]);
  await page.evaluate(() => window.app.engine.pause(0));
  const before = await page.evaluate(() => window.app.engine.position(0));
  await page.mouse.wheel(0, -100);
  await expect.poll(() => page.evaluate(() => window.app.engine.position(0))).toBeCloseTo(before + 0.004, 4);
});

test('C6 the desk draws at 55 fps or better with both decks playing', async () => {
  const { page } = run;
  await reset(page);
  await page.evaluate(() => { const { engine } = window.app; engine.setSync(1, true); engine.play(0); engine.play(1); engine.setEffect(0, { name: 'echo', on: true }); });
  const rate = await page.evaluate(async () => {
    const start = window.app.frames.count;
    const from = performance.now();
    await new Promise((r) => setTimeout(r, 6000));
    return ((window.app.frames.count - start) * 1000) / (performance.now() - from);
  });
  console.log(`desk ${rate.toFixed(1)} fps`);
  expect(rate).toBeGreaterThanOrEqual(55);
});

test('E6 a song is handed to the audio thread, which never has to copy it while music plays', async () => {
  const { page } = run;
  await reset(page);
  const sent = await page.evaluate(async () => {
    const { app } = window;
    const real = MessagePort.prototype.postMessage;
    const large: { bytes: number; left: number }[] = [];
    const weigh = (value: unknown): ArrayBufferView[] => (ArrayBuffer.isView(value) ? [value] : Array.isArray(value) ? value.flatMap(weigh) : value && typeof value === 'object' ? Object.values(value).flatMap(weigh) : []);
    MessagePort.prototype.postMessage = function (this: MessagePort, message: unknown, ...rest: unknown[]) {
      const views = weigh(message);
      const bytes = views.reduce((sum, v) => sum + v.byteLength, 0);
      (real as (...all: unknown[]) => void).call(this, message, ...rest);
      // What was handed over is empty on this side afterwards. What was copied is still there.
      if (bytes > 1e6) large.push({ bytes, left: views.reduce((sum, v) => sum + v.byteLength, 0) });
    } as typeof real;
    app.engine.play(0);
    await app.desk.load(1, 'practice-lift-the-lights', { force: true });
    app.desk.toggleSandbox(); await new Promise((r) => setTimeout(r, 300)); app.desk.toggleSandbox();
    MessagePort.prototype.postMessage = real;
    return { large, sandboxAudio: app.engine.decks[0].playing, track: app.engine.decks[1].track?.id };
  });
  // The new song, and the playing one for the hidden deck of the sandbox.
  expect(sent.large).toHaveLength(2);
  for (const { bytes, left } of sent.large) { expect(bytes).toBeGreaterThan(50e6); expect(left).toBe(0); }
  expect(sent).toMatchObject({ sandboxAudio: true, track: 'practice-lift-the-lights' });
  // The audio thread must not throw a song away either, because it stands still for up to 30 ms while it frees the memory.
  const memory = await page.evaluate(async () => {
    const { app } = window;
    const { memory: kept } = app.engine.backend as unknown as { memory: { kept: number } };
    // Twice, so that what comes back is as large as what the deck gets next, whatever was played before this test.
    for (let i = 0; i < 2; i++) await app.desk.load(1, 'practice-glass-garden', { force: true });
    await new Promise((r) => setTimeout(r, 200));
    const back = kept.kept;
    const real = window.ArrayBuffer;
    let made = 0;
    window.ArrayBuffer = new Proxy(real, { construct(target, [size]) { if (size > 1e6) made++; return new target(size as number); } });
    app.engine.upgrade(1, (app.engine as unknown as { audio: Parameters<typeof app.engine.upgrade>[1][] }).audio[1]!);
    window.ArrayBuffer = real;
    return { back, made };
  });
  // Two channels of four stems came back, and the next song went into them.
  expect(memory).toEqual({ back: 8, made: 0 });
});
