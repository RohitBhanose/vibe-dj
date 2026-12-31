import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { IN_EDITORS, launch, ROOT, shot, type Running } from './harness';
import { song as songFile } from './song-file';

let run: Running;
const pressed = new Set<string>();
test.beforeAll(async () => { run = await launch({ args: ['--use-fake-device-for-media-stream'] }); });
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

/** Presses a control the way he does and remembers that it was tried. */
async function press(page: Page, id: string, way: 'mouse' | 'keyboard' = 'mouse'): Promise<void> {
  const target = page.locator(`[data-control="${id}"]:visible`).first();
  if (way === 'mouse') await target.click(); else { await target.focus(); await page.keyboard.press('Enter'); }
  pressed.add(id);
}
const song = (page: Page, deck: 0 | 1, slug: string, at = 30): Promise<void> => page.evaluate(async ([d, s, t]) => {
  const { desk, engine } = window.app;
  engine.stop(d);
  await desk.load(d, `practice-${s}`, { force: true });
  desk.browse({ list: null, search: '', selected: `practice-${s}` });
  engine.seek(d, t);
}, [deck, slug, at] as const);

test('C1 "Beat off?": eight taps on the space bar put a wrong beat right, and every button of the panel works', async () => {
  const { page } = run;
  const path = join(mkdtempSync(join(ROOT, '.tmp/data/songs-')), 'Off Beat.wav');
  songFile(path, 94, 0.8);
  await page.evaluate(async (file) => {
    const { app } = window;
    await app.importSongs([file]);
    const track = [...app.library.tracks.values()].find((t) => t.title === 'Off Beat')!;
    // As if the app had misheard it.
    app.library.update(track.id, { analysis: { ...track.analysis!, sure: false, grid: { bpm: 123.5, beatsPerBar: 4, anchors: [{ beat: 0, time: 0.4 }] } } });
    await app.desk.load(0, track.id, { force: true });
    await app.desk.load(1, track.id, { force: true });
  }, path);
  await expect(page.locator('.notice')).toContainText('hard to hear');
  // The practice songs have no such button, so both decks and the keyboard are tried here.
  await press(page, '2.beat', 'keyboard');
  await expect(page.locator('.beat-fix')).toContainText('Does it fit the song?');
  await press(page, 'beat-done');
  await page.evaluate(() => { const { app } = window; app.engine.eject(1); const t = [...app.library.tracks.values()].find((x) => x.title === 'Off Beat')!; app.library.update(t.id, { gridChecked: false }); });
  await press(page, '1.beat');
  await expect(page.locator('.beat-fix')).toContainText('Does it fit the song?');
  const heard = (): Promise<number> => page.evaluate(() => { const { engine } = window.app; return ((engine.position(0) - window.app.latency - 0.1) * 94) / 60; });
  await expect.poll(heard).toBeGreaterThan(2);
  // On the beat that is heard, as a person does.
  for (let i = 0; i < 8; i++) {
    await page.waitForFunction((next) => ((window.app.engine.position(0) - window.app.latency - 0.1) * 94) / 60 >= next, Math.floor(await heard()) + 1, { polling: 4 });
    await page.keyboard.press('Space');
    if (i === 2) await expect(page.locator('.beat-say')).toHaveText('Keep going, 5 more.');
  }
  await expect(page.locator('.beat-say')).toContainText('Found it', { timeout: 30_000 });
  await shot(page, 'beat-off');
  const grid = (): Promise<{ bpm: number; first: number }> => page.evaluate(() => { const g = window.app.engine.grid(0)!; return { bpm: g.bpm, first: g.anchors[0]!.time }; });
  const found = await grid();
  expect(found.bpm).toBe(94);
  const off = ((found.first - 0.1) * 94) / 60;
  expect(Math.abs(off - Math.round(off)) * 638).toBeLessThan(12);
  await press(page, 'beat-half'); expect((await grid()).first - found.first).toBeCloseTo(30 / 94, 4);
  await press(page, 'beat-slower', 'keyboard'); expect((await grid()).bpm).toBe(47);
  await press(page, 'beat-faster'); expect((await grid()).bpm).toBe(94);
  await press(page, 'beat-undo'); expect((await grid()).bpm).toBe(123.5);
  await press(page, 'beat-play'); expect(await page.evaluate(() => window.app.engine.decks[0].playing)).toBe(false);
  await press(page, 'beat-play');
  await press(page, 'beat-tap'); await expect(page.locator('.beat-say')).toHaveText('Keep going, 7 more.');
  await press(page, 'beat-one'); expect(await page.evaluate(() => window.app.desk.fix?.changed)).toBeDefined();
  await press(page, 'beat-done');
  await expect(page.locator('.beat-fix')).toHaveCount(0);
  expect(await page.evaluate(async () => { const { library, desk, engine } = window.app; const t = [...library.tracks.values()].find((x) => x.title === 'Off Beat')!; const { gridChecked } = t; engine.eject(0); desk.closePanel(); await library.remove([t.id]); return gridChecked; })).toBe(true);
});

test('C1 the beatgrid editor does what each button says, by mouse and by keyboard', async () => {
  const { page } = run;
  await song(page, 0, 'glass-garden');
  const read = (): Promise<{ bpm: number; first: number; pins: number; beats: number; click: boolean; checked: boolean; taps: number }> => page.evaluate(() => {
    const g = window.app.desk.grid!;
    return { bpm: g.grid!.bpm, first: g.grid!.anchors[0]!.time - (g.grid!.anchors[0]!.beat * 60) / g.grid!.bpm, pins: g.grid!.anchors.length - 1, beats: g.grid!.beatsPerBar, click: g.metronome, checked: window.app.engine.decks[0].track!.gridChecked, taps: g.taps.length };
  });
  for (const way of ['mouse', 'keyboard'] as const) {
    await press(page, 'grid-open', way);
    await expect(page.getByRole('heading', { name: 'Beatgrid of Glass Garden' })).toBeVisible();
    const start = await read();
    await press(page, 'grid-halve', way); expect((await read()).bpm).toBeCloseTo(start.bpm / 2, 3);
    await press(page, 'grid-double', way); expect((await read()).bpm).toBeCloseTo(start.bpm, 3);
    for (const [id, ms] of [['back5', -5], ['back1', -1], ['forward1', 1], ['forward5', 5]] as const) {
      const before = await read();
      await press(page, `grid-${id}`, way);
      expect((await read()).first - before.first, id).toBeCloseTo(ms / 1000, 5);
    }
    await page.evaluate(() => { window.app.engine.seek(0, 30.1); });
    await press(page, 'grid-one', way);
    expect(await page.evaluate(() => { const { engine } = window.app; return engine.beat(0)! % 4; })).toBeCloseTo(0, 1);
    await page.evaluate(() => { window.app.engine.seek(0, 60.05); });
    await press(page, 'grid-anchor', way); expect((await read()).pins).toBe(1);
    await press(page, 'grid-clear', way); expect((await read()).pins).toBe(0);
    await press(page, 'grid-click', way); expect((await read()).click).toBe(true);
    await press(page, 'grid-click', way); expect((await read()).click).toBe(false);
    const { checked } = await read();
    await press(page, 'grid-checked', way); expect((await read()).checked).toBe(!checked);
    await page.getByRole('button', { name: '3', exact: true }).last().click(); expect((await read()).beats).toBe(3);
    await page.getByRole('button', { name: '4', exact: true }).last().click(); expect((await read()).beats).toBe(4);
    // Four taps, half a second apart, are 120 BPM.
    await page.evaluate(() => { const { engine } = window.app; engine.seek(0, 10); });
    for (let i = 0; i < 4; i++) { await page.evaluate((n) => window.app.engine.seek(0, 10 + n * 0.5), i); await press(page, 'grid-tap', way); }
    expect((await read()).bpm).toBeCloseTo(120, 2);
    const field = page.locator('[data-control="grid-bpm"]');
    await field.fill('122'); await field.press('Enter');
    expect((await read()).bpm).toBe(122);
    await press(page, 'grid-close', way);
    await expect(page.locator('.browser')).toBeVisible();
  }
  // What he repaired is kept with the song, not only with the deck.
  expect(await page.evaluate(() => window.app.library.get('practice-glass-garden')!.analysis!.grid.bpm)).toBe(122);
});

test('C5 a custom pad is written, corrected, saved, played, kept and emptied', async () => {
  const { page } = run;
  await song(page, 0, 'glass-garden');
  await page.evaluate(() => { window.app.desk.setPadPage(0, 'custom'); window.app.engine.play(0); });
  const pad = page.locator('[data-control="1.pad1"]');
  await pad.click();
  await expect(page.getByRole('heading', { name: 'Custom pad 1' })).toBeVisible();
  await page.locator('[data-control="pad-script"]').fill('lop 4');
  await press(page, 'pad-save');
  await expect(page.locator('.pad-editor .error')).toContainText('lop');
  await page.locator('[data-control="pad-script"]').fill('');
  // The list of commands writes for him.
  await page.getByLabel('Search commands').fill('loop');
  await page.locator('.commands li button').first().click();
  await expect(page.locator('[data-control="pad-script"]')).toHaveValue(/loop/);
  await page.locator('[data-control="pad-script"]').fill("loop 4 & effect_active 'echo' on");
  await page.locator('[data-control="pad-label"]').fill('Loop + echo');
  await shot(page, 'editor-pad');
  await press(page, 'pad-save', 'keyboard');
  await expect(pad).toContainText('Loop + echo');
  await pad.click();
  expect(await page.evaluate(() => { const [d] = window.app.engine.decks; return [d.loop?.beats, d.effect.on, d.effect.name]; })).toEqual([4, true, 'echo']);
  expect(await page.evaluate(async () => (await window.app.bridge.call('boot')).settings.customPads[0])).toEqual({ label: 'Loop + echo', script: "loop 4 & effect_active 'echo' on" });
  // While it is held, and undone after.
  await page.evaluate(() => { window.app.engine.setEffect(0, { on: false }); window.app.desk.editPad(1); });
  await page.locator('[data-control="pad-script"]').fill("while_pressed effect_active 'reverb'");
  await page.locator('[data-control="pad-script"]').press('Enter');
  await expect(page.locator('.pad-editor .error')).toContainText('goes after a command');
  await page.locator('[data-control="pad-script"]').fill("effect_active 'reverb' on while_pressed");
  await page.locator('[data-control="pad-script"]').press('Enter');
  await page.locator('[data-control="1.pad2"]').hover();
  await page.mouse.down(); expect(await page.evaluate(() => { const { effect } = window.app.engine.decks[0]; return effect.on && effect.name; })).toBe('reverb');
  await page.mouse.up(); expect(await page.evaluate(() => window.app.engine.decks[0].effect.on)).toBe(false);
  await pad.click({ button: 'right' });
  await press(page, 'pad-close');
  await expect(pad).toContainText('Loop + echo');
  await pad.click({ button: 'right' });
  await press(page, 'pad-empty');
  await expect(pad).toContainText('Add');
  await pad.click(); await press(page, 'pad-close', 'keyboard');
  await page.evaluate(() => { window.app.desk.editPad(1); }); await press(page, 'pad-empty', 'keyboard');
  expect(await page.evaluate(() => window.app.desk.settings.customPads.every((p) => p.script === ''))).toBe(true);
});

test('C5 the key editor moves a key, tells what lost it, takes own commands and puts everything back', async () => {
  const { page } = run;
  await song(page, 1, 'last-local');
  const sync = (): Promise<boolean> => page.evaluate(() => window.app.engine.decks[1].sync);
  await page.locator('[data-control="keys-open"]').click();
  await page.getByRole('button', { name: /^Sync, deck 2/ }).click();
  await page.keyboard.press('Alt+KeyH');
  await expect(page.getByRole('button', { name: /^Sync, deck 2: Alt\+H/ })).toBeVisible();
  const was = await sync();
  await page.keyboard.press('Alt+KeyH'); expect(await sync()).toBe(!was);
  await page.keyboard.press('Alt+KeyU'); expect(await sync(), 'the old key is free').toBe(!was);
  // Taking the key of another control says which one.
  await page.getByRole('button', { name: /^Sync, deck 2/ }).click();
  await page.keyboard.press('Alt+Digit4');
  await expect(page.locator('.strip')).toContainText('It used to be Loop, deck 1');
  await expect(page.getByRole('button', { name: 'Loop, deck 1: no key' })).toBeVisible();
  await shot(page, 'editor-keys');
  // His own command on a key of his own.
  await page.locator('[data-control="key-add"]').click();
  await page.locator('[data-control="key-script"]').fill('nonsense 5');
  await page.keyboard.press('Enter');
  await expect(page.locator('.key-new .error')).toBeVisible();
  await page.locator('[data-control="key-script"]').fill('deck 2 loop 8');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Alt+KeyJ');
  await page.evaluate(() => window.app.engine.play(1));
  await page.keyboard.press('Alt+KeyJ');
  expect(await page.evaluate(() => window.app.engine.decks[1].loop?.beats)).toBe(8);
  // Escape leaves everything as it was, and every key can come home.
  await page.getByRole('button', { name: /^Cue, deck 1/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Cue, deck 1: Alt+2' })).toBeVisible();
  await page.getByRole('button', { name: 'Put all keys back' }).click();
  await expect(page.getByRole('button', { name: 'Loop, deck 1: Alt+4' })).toBeVisible();
  expect(await page.evaluate(async () => (await window.app.bridge.call('boot')).settings.keys)).toEqual({});
  await page.locator('[data-control="keys-open"]').first().click();
  await page.evaluate(() => { window.app.desk.closePanel(); window.app.engine.stop(1); });
});

/** A controller that exists only here. It speaks the same messages as a real one. */
const plugIn = (page: Page): Promise<void> => page.evaluate(() => {
  const input = { name: 'Pretend Deck 2', state: 'connected', onmidimessage: null as ((e: { data: Uint8Array }) => void) | null };
  const access = { inputs: new Map([['1', input]]), outputs: new Map(), onstatechange: null };
  Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: () => Promise.resolve(access) });
  (window as unknown as { send: (...data: number[]) => void }).send = (...data) => input.onmidimessage?.({ data: Uint8Array.from(data) });
});
const send = (page: Page, ...messages: number[][]): Promise<void> => page.evaluate((all) => { for (const m of all) (window as unknown as { send: (...data: number[]) => void }).send(...m); }, messages);

test('C5 a simulated MIDI controller is learned control by control, plays the desk and is remembered', async () => {
  const { page } = run;
  await song(page, 0, 'glass-garden');
  await plugIn(page);
  await page.locator('[data-control="midi-open"]').click();
  await expect(page.locator('.midi-head')).toContainText('Pretend Deck 2');
  const learn = async (id: string, ...messages: number[][]): Promise<void> => {
    await page.locator(`[data-midi="${id}"]`).click();
    await expect(page.locator('.midi-head [role=status]')).toContainText('Now move the control');
    await send(page, ...messages);
    await expect(page.locator(`.midi-control.bound [data-midi="${id}"]`)).toBeVisible();
  };
  await learn('1.low', [0xb0, 20, 60], [0xb0, 20, 61], [0xb0, 20, 63]);
  await learn('crossfader', [0xb0, 21, 10], [0xb0, 21, 12], [0xb0, 21, 14]);
  await learn('1.jog', [0xb1, 22, 65], [0xb1, 22, 65], [0xb1, 22, 66]);
  await learn('1.play', [0x90, 40, 127], [0x80, 40, 0]);
  await learn('1.cue', [0x90, 41, 127], [0x80, 41, 0]);
  await shot(page, 'editor-midi');
  await send(page, [0xb0, 20, 0]); expect(await page.evaluate(() => window.app.engine.decks[0].knobs.low)).toBe(0);
  await send(page, [0xb0, 20, 64]); expect(await page.evaluate(() => window.app.engine.decks[0].knobs.low)).toBe(0.5);
  await send(page, [0xb0, 21, 127]); expect(await page.evaluate(() => window.app.engine.crossfader)).toBe(1);
  const at = await page.evaluate(() => window.app.engine.position(0));
  await send(page, [0xb1, 22, 74]);
  await expect.poll(() => page.evaluate(() => window.app.engine.position(0))).toBeGreaterThan(at);
  await send(page, [0x90, 40, 127], [0x80, 40, 0]); expect(await page.evaluate(() => window.app.engine.decks[0].playing)).toBe(true);
  await send(page, [0x90, 40, 127], [0x90, 40, 0]); expect(await page.evaluate(() => window.app.engine.decks[0].playing)).toBe(false);
  await page.evaluate(() => { const { engine } = window.app; engine.setCue(0, 30); engine.seek(0, engine.decks[0].cue); });
  await send(page, [0x90, 41, 127]); expect(await page.evaluate(() => window.app.engine.decks[0].playing), 'held').toBe(true);
  await send(page, [0x80, 41, 0]); expect(await page.evaluate(() => window.app.engine.decks[0].playing), 'let go').toBe(false);
  // Taking one control away leaves the rest.
  await page.getByRole('button', { name: 'Forget Low' }).click();
  await send(page, [0xb0, 20, 0]); expect(await page.evaluate(() => window.app.engine.decks[0].knobs.low)).toBe(0.5);
  const kept = await page.evaluate(async () => (await window.app.bridge.call('boot')).settings.midi);
  expect(kept).toHaveLength(1);
  expect(kept[0]!.bindings.map((b) => b.control).sort()).toEqual(['1.cue', '1.jog', '1.play', 'crossfader']);
  await page.getByRole('button', { name: 'Forget all' }).click();
  await expect(page.locator('.midi-control.bound')).toHaveCount(0);
  await page.locator('[data-control="midi-open"]').first().click();
});

test('C1 the plan of a night is filled, reordered and emptied with the mouse', async () => {
  const { page } = run;
  const plan = (): Promise<Record<string, string[]>> => page.evaluate(() => window.app.desk.settings.plan);
  await page.evaluate(() => { window.app.desk.browse({ list: null, search: '', sort: 'title', down: false }); });
  await page.locator('[data-control="plan-open"]').click();
  const row = (slug: string) => page.locator(`[data-track="practice-${slug}"]`);
  for (const [part, slug, way] of [['opening', 'chai-and-chrome', 'mouse'], ['rise', 'corner-shop-gold', 'keyboard'], ['peak', 'dil-on-the-line', 'mouse'], ['close', 'front-row-baraat', 'keyboard']] as const) {
    await row(slug).click();
    await press(page, `plan-${part}`, way);
    expect((await plan())[part]).toEqual([`practice-${slug}`]);
  }
  await row('glass-garden').dragTo(page.locator('.night section').nth(2));
  expect((await plan()).peak).toEqual(['practice-dil-on-the-line', 'practice-glass-garden']);
  await shot(page, 'plan');
  await page.getByRole('button', { name: 'Glass Garden earlier' }).click();
  expect((await plan()).peak).toEqual(['practice-glass-garden', 'practice-dil-on-the-line']);
  await page.getByRole('button', { name: 'Take Glass Garden out of the plan' }).click();
  expect((await plan()).peak).toEqual(['practice-dil-on-the-line']);
  expect(await page.evaluate(async () => (await window.app.bridge.call('boot')).settings.plan.opening)).toEqual(['practice-chai-and-chrome']);
  for (const name of ['Chai and Chrome', 'Corner Shop Gold', 'Dil on the Line', 'Front Row Baraat']) await page.getByRole('button', { name: `Take ${name} out of the plan` }).click();
  await page.locator('[data-control="plan-open"]').click();
});

test('C1 Record writes a file he can find, and the microphone reaches the room', async () => {
  const { page } = run;
  for (const way of ['mouse', 'keyboard'] as const) {
    const before = await page.evaluate(() => window.app.recordings.length);
    await song(page, 0, 'glass-garden');
    await press(page, 'record', way);
    await page.evaluate(() => { const { engine } = window.app; engine.setCrossfader(0); engine.setVolume(0, 1); engine.play(0); });
    await expect(page.locator('[data-control="record"]')).toContainText('Recording 0:02', { timeout: 8000 });
    await press(page, 'record', way);
    await expect.poll(() => page.evaluate(() => window.app.recordings.length)).toBe(before + 1);
    await page.evaluate(() => window.app.engine.stop(0));
    // The decks are silent, so whatever moves the meter now came in through the microphone. The pretend one beeps about once a second.
    const loudest = (): Promise<number> => page.evaluate(async () => { let most = 0; for (let i = 0; i < 60; i++) { most = Math.max(most, window.app.meter.rms[2]); await new Promise((r) => setTimeout(r, 40)); } return most; });
    await page.waitForTimeout(300);
    expect(await loudest()).toBeLessThan(0.001);
    await press(page, 'mic', way);
    expect(await loudest()).toBeGreaterThan(0.05);
    await press(page, 'mic', way);
    await page.waitForTimeout(300);
    expect(await loudest()).toBeLessThan(0.001);
  }
});

test('C1 no button of the editors was left out', async () => {
  const all = await run.page.evaluate(() => [...window.app.controls.map.keys()]);
  expect([...pressed].sort()).toEqual(all.filter((id) => IN_EDITORS.test(id)).sort());
});
