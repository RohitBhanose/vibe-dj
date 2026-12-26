import { expect, test } from '@playwright/test';
import { launch, type Running } from './harness';

let run: Running;
test.beforeAll(async () => { run = await launch(); await run.page.evaluate(() => { window.app.openDesk('full'); }); await run.page.waitForSelector('.desk'); });
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

test.beforeEach(async () => {
  await run.page.evaluate(async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    const { desk, engine } = window.app;
    desk.clear(); desk.showAll(); desk.setPadPage(0, 'hotcues'); desk.setPadPage(1, 'hotcues');
    await Promise.all([desk.load(0, 'practice-glass-garden', { fresh: true }), desk.load(1, 'practice-front-row-baraat', { fresh: true })]);
    engine.seek(0, 16); engine.seek(1, 16);
  });
});

type Side = 0 | 1;
const deck = <T>(side: Side, read: string): Promise<T> => run.page.evaluate(([s, r]) => new Function('d', 'e', 's', `return ${r}`)(window.app.engine.decks[s as Side], window.app.engine, s) as T, [side, read] as const);
const press = (combo: string): Promise<void> => run.page.keyboard.press(combo);

const SIDES: [Side, Record<string, string>][] = [
  [0, { play: '1', cue: '2', stop: '3', loop: '4', half: '5', double: '6', sync: 'q', back: 'w', forward: 'e', slower: 'r', faster: 't', reset: 'y', page: 'g' }],
  [1, { play: '7', cue: '8', stop: '9', loop: '0', half: 'Minus', double: 'Equal', sync: 'u', back: 'i', forward: 'o', slower: 'p', faster: 'BracketLeft', reset: 'BracketRight', page: 'Quote' }],
];

for (const [side, key] of SIDES) {
  test(`C2 transport, loop, sync, nudge and tempo keys of deck ${side + 1}`, async () => {
    const alt = (k: string): string => `Alt+${/^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : /^\d$/.test(k) ? `Digit${k}` : k}`;
    await press(alt(key.play!)); expect(await deck(side, 'd.playing')).toBe(true);
    await run.page.waitForTimeout(300);
    await press(alt(key.loop!)); expect(await deck(side, 'd.loop.beats')).toBe(4);
    await press(alt(key.half!)); expect(await deck(side, 'd.loop.beats')).toBe(2);
    await press(alt(key.double!)); expect(await deck(side, 'd.loop.beats')).toBe(4);
    await press(alt(key.loop!)); expect(await deck(side, 'd.loop')).toBeNull();
    await press(alt(key.sync!)); expect(await deck(side, 'd.sync')).toBe(true);
    await press(alt(key.sync!));
    await press(alt(key.reset!)); expect(await deck(side, 'd.pitch')).toBe(0);
    await press(alt(key.faster!)); await press(alt(key.faster!)); await press(alt(key.slower!)); expect(await deck<number>(side, 'd.pitch')).toBeCloseTo(0.1, 5);
    for (const [name, sign] of [['back', -1], ['forward', 1]] as const) {
      await run.page.keyboard.down('Alt'); await run.page.keyboard.down(alt(key[name]!).slice(4)); expect(Math.sign(await deck<number>(side, 'd.bend'))).toBe(sign);
      await run.page.keyboard.up(alt(key[name]!).slice(4)); expect(await deck(side, 'd.bend')).toBe(0); await run.page.keyboard.up('Alt');
    }
    await press(alt(key.stop!)); expect(await deck(side, 'd.playing')).toBe(false);
    expect(await deck<number>(side, 'e.position(s) - d.cue')).toBeCloseTo(0, 3);
    await run.page.keyboard.down('Alt'); await run.page.keyboard.down(alt(key.cue!).slice(4)); await run.page.waitForTimeout(150);
    expect(await deck(side, 'd.playing')).toBe(true); await run.page.keyboard.up(alt(key.cue!).slice(4)); expect(await deck(side, 'd.playing')).toBe(false); await run.page.keyboard.up('Alt');
    await press(alt(key.page!)); expect(await run.page.evaluate((s) => window.app.desk.padPage[s as Side], side)).toBe('beatjump');
  });
}

test('C2 all sixteen pad keys, and a roll that lasts as long as it is held', async () => {
  const keys: [Side, string[]][] = [[0, ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyZ', 'KeyX', 'KeyC', 'KeyV']], [1, ['KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'KeyM', 'Comma', 'Period', 'Slash']]];
  for (const [side, codes] of keys) for (const [i, code] of codes.entries()) { await press(`Alt+${code}`); expect(await deck(side, `d.hotCues[${i}] !== null`), code).toBe(true); }
  await run.page.evaluate(() => { window.app.desk.setPadPage(0, 'looproll'); window.app.engine.play(0); });
  await run.page.waitForTimeout(200);
  await run.page.keyboard.down('Alt'); await run.page.keyboard.down('KeyF');
  expect(await deck(0, 'd.roll')).toBe(0.5);
  await run.page.keyboard.up('KeyF'); await run.page.keyboard.up('Alt');
  expect(await deck(0, 'd.roll')).toBeNull();
});

test('C2 loading, crossfader glides, both tempos, and Alt does not leave the page or open a menu', async () => {
  const { page } = run;
  await page.evaluate(() => window.app.desk.browse({ selected: 'practice-paper-boats' }));
  await press('Control+ArrowLeft'); await expect.poll(() => deck(0, 'd.track.title'), { timeout: 10000 }).toBe('Paper Boats');
  await page.evaluate(() => window.app.desk.browse({ selected: 'practice-river-swing' }));
  await press('Control+ArrowRight'); await expect.poll(() => deck(1, 'd.track.title'), { timeout: 10000 }).toBe('River Swing');
  await press('Alt+ArrowLeft'); await expect.poll(() => page.evaluate(() => window.app.engine.crossfader)).toBe(0);
  await press('Alt+ArrowRight'); await expect.poll(() => page.evaluate(() => window.app.engine.crossfader)).toBe(1);
  await press('Alt+ArrowUp'); expect(await deck<number>(0, 'd.pitch')).toBeCloseTo(0.5, 3); expect(await deck<number>(1, 'd.pitch')).toBeCloseTo(0.5, 3);
  await press('Alt+ArrowDown'); expect(await deck<number>(0, 'd.pitch')).toBeCloseTo(0, 2);
  await press('Alt'); await press('F10');
  expect(page.url()).toContain('app://vibe/');
  expect(await page.locator('.desk').count()).toBe(1);
});

test('C2 Tab moves through the browser, plain letters search, N cuts the crossfader', async () => {
  const { page } = run;
  const focus = (): Promise<string> => page.evaluate(() => { const e = document.activeElement as HTMLElement; return e.id || (e.closest('.lists') ? 'lists' : e.className); });
  await press('Tab'); expect(await focus()).toBe('search');
  await press('Tab'); expect(await focus()).toBe('lists');
  await press('Tab'); expect(await focus()).toBe('song-rows');
  await press('ArrowDown'); await press('ArrowDown');
  expect(await page.evaluate(() => window.app.desk.browser.selected)).toBeTruthy();
  await press('Shift+Tab'); expect(await focus()).toBe('lists');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.type('lezim');
  expect(await page.inputValue('#search')).toBe('lezim');
  expect(await page.locator('.song').count()).toBe(1);
  await press('Escape'); expect(await page.inputValue('#search')).toBe('');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.down('KeyN'); expect(await page.evaluate(() => window.app.engine.crossfaderCut)).toBe(true);
  await page.keyboard.up('KeyN'); expect(await page.evaluate(() => window.app.engine.crossfaderCut)).toBe(false);
  await page.focus('#search'); await page.keyboard.type('nnn'); expect(await page.inputValue('#search')).toBe('nnn'); await press('Escape');
});
