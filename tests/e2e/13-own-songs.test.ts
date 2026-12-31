import { cpSync, mkdtempSync, renameSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { DRILLS } from '@/lessons/curriculum';
import { launch, ROOT, shot, type Running } from './harness';
import { Player } from './player';
import { song } from './song-file';

let run: Running;
let files: string[] = [];
/** Each test can also run alone. */
const bring = (): Promise<unknown> => run.page.evaluate((paths) => window.app.importSongs(paths), files);
test.beforeAll(async () => {
  const folder = mkdtempSync(join(ROOT, '.tmp/data/songs-'));
  files = ([['Sunset Road', 118, 1], ['Late Train', 120, 0.5], ['Rain Dance', 122.5, 0.8], ['Paper Moon', 125, 0.35], ['Jingle', 120, 0.8]] as const).map(([name, bpm, strength]) => {
    const path = join(folder, `${name}.wav`);
    song(path, bpm, strength, name === 'Jingle' ? 40 : 300);
    return path;
  });
  run = await launch({ size: [1280, 720], at: 'map', env: { VIBE_DJ_DIALOG: files.join('|') } });
});
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

const OWN = ['Late Train', 'Paper Moon', 'Rain Dance', 'Sunset Road'];
const titles = (): Promise<string[]> => run.page.locator('.song .c-title').allTextContents().then((all) => all.map((t) => t.trim()).sort());

test('B2 D1 he adds his own songs on the map, and the very first drill plays them and nothing else', async () => {
  const { page } = run;
  const p = new Player(page);
  expect(await page.locator('header button, nav button').evaluateAll((all) => all.filter((el) => el.getClientRects().length > 0 && el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent))).toEqual([]);
  await shot(page, 'map-add-songs');
  await p.button('Use my own songs');
  await page.getByRole('button', { name: 'Choose files' }).click();
  await expect(page.locator('.sheet-card .result')).toHaveText('5 songs added.', { timeout: 60_000 });
  await expect(page.getByRole('dialog')).toContainText('The drills now play your own songs. 4 of 5 fit.');
  await page.getByText('One song stays out of the drills').click();
  await expect(page.getByText('Jingle: it is too short')).toBeVisible();
  await shot(page, 'own-songs-added');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Use my own songs' })).toHaveCount(0);

  await p.button('Make some sound');
  await p.button('Start');
  await p.step('Press Play on deck 1');
  expect(await titles()).toEqual(['Jingle', ...OWN]);
  const first = await page.locator('.deck-1 .deck-song strong').textContent();
  expect(OWN).toContain(first);
  await p.click('1.play');
  await expect.poll(() => page.evaluate(() => window.app.meter.peaks[2])).toBeGreaterThan(0.05);
  await p.step('Press Cue'); await p.click('1.cue');
  await p.step('Pick another song');
  await page.locator('.song').filter({ hasText: OWN.find((t) => t !== first)! }).click();
  await p.click('2.load');
  await p.step('Press Play on deck 2'); await p.click('2.play');
  await p.step('Slide the crossfader');
  await shot(page, 'own-songs-first-drill');
  await p.crossfade(1); await p.won();
});

test('D1 the desk makes a quiet song of his as strong as a loud one while he has no Gain knob', async () => {
  const { page } = run;
  await bring();
  await page.evaluate(() => window.app.lessons.open('3.2', 1));
  await page.evaluate(() => { void window.app.lessons.start(); });
  await page.waitForFunction(() => window.app.lessons.stage?.ready || window.app.lessons.stage?.problem, null, { timeout: 20_000 });
  const decks = await page.evaluate(() => { const { engine } = window.app; return ([0, 1] as const).map((d) => ({ title: engine.decks[d].track!.title, loudness: engine.loudness(d) })); });
  for (const d of decks) expect(OWN).toContain(d.title);
  expect(decks[0]!.title).not.toBe(decks[1]!.title);
  expect(Math.abs(decks[0]!.loudness - decks[1]!.loudness)).toBeLessThan(1);
  await page.evaluate(() => window.app.home());
});

test('D1 the drills that need a practice song say why, and the card still fits at 1280x720', async () => {
  const { page } = run;
  await bring();
  await page.evaluate(() => window.app.saveSettings({ openAll: true, latency: { [window.app.latencyKey]: 20 } }));
  const wrong: string[] = [];
  for (const drill of DRILLS.filter((d) => d.practice)) {
    await page.evaluate((x) => window.app.lessons.open(x, 1), drill.id);
    await expect(page.locator('.card')).toContainText(drill.practice!.why);
    wrong.push(...await page.evaluate((x) => {
      const card = document.querySelector('.card')!;
      const edge = card.getBoundingClientRect();
      if (card.scrollHeight > card.clientHeight) return [`${x}: the card is ${card.scrollHeight - card.clientHeight} px too small`];
      return [...card.querySelectorAll('h2, p, .main')].filter((el) => { const b = el.getBoundingClientRect(); return b.top < edge.top || b.bottom > edge.bottom; }).map((el) => `${x}: "${el.textContent}" does not fit in the card`);
    }, drill.id));
    if (drill.id === '8.1') await shot(page, 'own-songs-practice-note');
  }
  expect(wrong).toEqual([]);
  await page.evaluate(() => window.app.home());
});

test('E5 a song with a cover and a long title leaves every button of the deck in sight, on every level', async () => {
  const { page } = run;
  await bring();
  await page.evaluate(async (names) => {
    const { app } = window;
    const two = names.map((name) => [...app.library.tracks.values()].find((t) => t.title === name)!);
    for (const t of two) { t.title = `${t.title} (Official Video) [Remastered 2024]`; t.artist = 'Somebody feat. Somebody Else'; t.hasCover = true; }
    await app.saveSettings({ openAll: true, deckSongs: [two[0]!.id, two[1]!.id], latency: { [app.latencyKey]: 20 } });
  }, ['Rain Dance', 'Late Train']);
  const wrong: string[] = [];
  for (const [width, height] of [[1280, 720], [1536, 816]] as const) {
    await page.setViewportSize({ width, height });
    for (const id of ['1.1', '2.2', '3.1', '4.1', '5.1', '7.1', '9.1', '11.1']) {
      await page.evaluate((x) => { window.app.home(); window.app.lessons.open(x, 1); }, id);
      await page.waitForFunction(() => window.app.engine.decks.every((d) => d.track));
      // Moved tempos are shown with two decimals, which is the widest it gets.
      await page.evaluate(() => { window.app.engine.setPitch(0, 1.5); window.app.changed(); window.app.desk.changed(); });
      await page.waitForTimeout(120);
      if (id === '3.1') await shot(page, 'own-songs-long-titles');
      wrong.push(...await page.evaluate((x) => [...document.querySelectorAll('.deck')].flatMap((deck) => {
        const edge = deck.getBoundingClientRect();
        const out = [...deck.querySelectorAll('.press, .deck-numbers, .counter, .overview')].filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.left < edge.left - 1 || b.right > edge.right + 1); }).map((el) => `${x}: "${el.textContent}" sticks out by ${Math.round(el.getBoundingClientRect().right - edge.right)} px`);
        const title = deck.querySelector('.deck-song strong')!.getBoundingClientRect().width;
        return title < 90 ? [...out, `${x}: only ${Math.round(title)} px for the title`] : out;
      }), `${id} at ${width}`));
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(async (names) => {
    const { app } = window;
    app.home();
    for (const t of app.library.tracks.values()) { const name = names.find((n) => t.title.startsWith(`${n} (`)); if (name) { t.title = name; t.artist = ''; t.hasCover = false; } }
    await app.saveSettings({ deckSongs: [null, null] });
  }, ['Rain Dance', 'Late Train']);
  // The covers are pretended, so the app looks for pictures that are not there.
  expect(run.errors.splice(0).filter((e) => !e.includes('404'))).toEqual([]);
  expect(wrong).toEqual([]);
});

test('D1 one press on the card takes his songs apart, and then the practice song is no longer needed', async () => {
  const { page } = run;
  await bring();
  // The separator itself has its own test. Here it finishes when it is told to.
  await page.evaluate(() => {
    const { loader } = window.app;
    const made: string[] = [];
    Object.assign(window, { made, real: loader.makeStems.bind(loader), finish: () => undefined });
    loader.stems = { ...loader.stems, engine: { kind: 'gpu', device: 'test' } };
    loader.makeStems = (track, progress) => { made.push(track.title); progress(0.4, ''); return new Promise((done) => { Object.assign(window, { finish: () => { loader.stems = { ...loader.stems, ready: { ...loader.stems.ready, [track.id]: 'separated' } }; done(); } }); }); };
    window.app.lessons.open('8.1', 1);
  });
  await expect(page.locator('.card')).toContainText('It plays a practice song because none of your own has stems yet.');
  await page.getByRole('button', { name: 'Make stems', exact: true }).click();
  await expect(page.locator('.card')).toContainText(/Taking .+ apart, 40%\. 3 more to go\. You can start with practice songs meanwhile\./);
  await shot(page, 'own-songs-making-stems');
  // The first one is enough to begin, and the card goes on to tell how far the others are.
  const finish = (): Promise<void> => page.evaluate(() => { (window as unknown as { finish(): void }).finish(); });
  await finish();
  await expect(page.locator('.card')).toContainText(/Taking .+ apart, 40%\. 2 more to go\. You can start already\./);
  for (const left of [2, 1, 0]) { await finish(); await expect.poll(() => page.evaluate(() => window.app.stems.jobs.length)).toBe(left); }
  await expect(page.locator('.card')).not.toContainText(/practice song|apart/);
  await page.evaluate(async () => {
    const { app, real } = window as unknown as { app: typeof window.app; real: typeof window.app.loader.makeStems };
    app.stems.cancelAll(); app.loader.makeStems = real; await app.loader.refreshStems(); app.home();
  });
});

test('D1 two songs of his without stems are both named on the card, with what plays in their place', async () => {
  const { page } = run;
  await bring();
  await page.evaluate(async (names) => {
    const { app } = window;
    app.loader.stems = { ...app.loader.stems, engine: { kind: 'gpu', device: 'test' } };
    const id = (title: string): string => [...app.library.tracks.values()].find((t) => t.title === title)!.id;
    await app.saveSettings({ deckSongs: [id(names[0]!), id(names[1]!)] });
    app.lessons.open('8.4', 1);
  }, ['Rain Dance', 'Late Train']);
  const card = page.locator('.card');
  await expect(card).toContainText('Rain Dance and Late Train have no stems yet, so practice songs play here.');
  await shot(page, 'own-songs-both-without-stems');
  // Downloads often have long titles. The card shows the start of them and still needs no scrollbar.
  const room = await page.evaluate(() => {
    const { app } = window;
    const two = app.settings.deckSongs.map((id) => app.library.get(id!)!);
    const names = two.map((t) => t.title);
    for (const t of two) t.title = `${t.title} (Official Video) [Remastered 2024] feat. Somebody`;
    app.home(); app.lessons.open('8.4', 1);
    return new Promise<{ text: string; over: number }>((done) => { setTimeout(() => {
      const el = document.querySelector('.card')!;
      done({ text: el.textContent!, over: el.scrollHeight - el.clientHeight });
      two.forEach((t, i) => { t.title = names[i]!; });
      app.home(); app.lessons.open('8.4', 1);
    }, 400); });
  });
  expect(room.text).toContain('Rain Dance (Official… and Late Train (Official… have no stems yet');
  expect(room.over).toBe(0);
  await page.getByRole('button', { name: 'Take Late Train off deck 2' }).click();
  await expect(card).toContainText('Rain Dance has no stems yet, so practice songs play here.');
  await page.getByRole('button', { name: 'Take Rain Dance off deck 1' }).click();
  await expect(card).toContainText('Load the songs you want taken apart, or just press Start.');
  await page.evaluate(async () => { const { app } = window; await app.loader.refreshStems(); app.home(); });
});

test('D1 a song he loads right after leaving a drill that still sounds stays on its deck', async () => {
  const { page } = run;
  await bring();
  await page.evaluate(() => { window.app.lessons.open('3.1', 1); void window.app.lessons.start(); });
  await page.waitForFunction(() => window.app.lessons.stage?.ready, null, { timeout: 20_000 });
  const after = await page.evaluate(async () => {
    const { app } = window;
    app.engine.play(0);
    app.home();
    app.lessons.open('3.2', 1);
    await app.desk.load(0, [...app.library.tracks.values()].find((t) => t.title === 'Rain Dance')!.id, { fresh: true });
    await new Promise((done) => { setTimeout(done, 900); });
    return { title: app.engine.decks[0].track?.title, volume: app.engine.decks[0].volume };
  });
  expect(after).toEqual({ title: 'Rain Dance', volume: 1 });
  await page.evaluate(() => { const { app } = window; app.home(); return app.saveSettings({ deckSongs: [null, null] }); });
});

test('D1 he puts his own choice on the decks before a drill, and the drill plays exactly those songs', async () => {
  const { page } = run;
  const p = new Player(page);
  await bring();
  const deck = (n: 1 | 2) => page.locator(`.deck-${n} .deck-song strong`);
  await page.evaluate(() => window.app.lessons.open('3.1', 1));
  await expect(page.locator('.songs-row')).toContainText('Load the songs you want on the decks');
  await page.locator('.song').filter({ hasText: 'Rain Dance' }).locator('.deck-1').click();
  await expect(deck(1)).toHaveText('Rain Dance');
  await page.locator('.song').filter({ hasText: 'Late Train' }).locator('.deck-2').click();
  await expect(page.locator('.songs-row .pick')).toHaveText([/Rain Dance/, /Late Train/]);
  await shot(page, 'own-choice');
  await p.button('Start');
  await page.waitForFunction(() => window.app.lessons.stage?.ready, null, { timeout: 20_000 });
  await expect(deck(1)).toHaveText('Rain Dance');
  await expect(deck(2)).toHaveText('Late Train');

  // His choice stays for the next drill, until he takes a song off again.
  await page.evaluate(() => { window.app.home(); window.app.lessons.open('1.3', 1); });
  await expect(deck(1)).toHaveText('Rain Dance');
  await page.getByRole('button', { name: 'Take Rain Dance off deck 1' }).click();
  await page.getByRole('button', { name: 'Take Late Train off deck 2' }).click();
  await expect(page.locator('.songs-row')).toContainText('Load the songs you want on the decks');
  await expect(deck(1)).toHaveText('Deck 1 is empty');
  // A song that cannot carry a drill says why.
  await page.locator('.song').filter({ hasText: 'Jingle' }).locator('.deck-1').click();
  await expect(page.locator('.card')).toContainText('Jingle cannot play here: it is too short.');
  await page.getByRole('button', { name: 'Take Jingle off deck 1' }).click();
  await page.evaluate(() => window.app.home());
});

test('B2 D1 a folder he drops becomes a list, and a drill takes its songs from there', async () => {
  const { page } = run;
  await bring();
  const folder = dirname(files[0]!);
  await page.evaluate((path) => { const { app } = window; app.openImport(); const real = app.bridge; Object.defineProperty(app, 'bridge', { value: { ...real, call: real.call.bind(real), pathOf: () => path }, configurable: true }); }, folder);
  await page.locator('.sheet-card').evaluate((el) => { const data = new DataTransfer(); data.items.add(new File([''], 'folder')); el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data })); });
  await expect(page.locator('.sheet-card .result')).toContainText(`The list “${basename(folder)}” holds this folder.`, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Close' }).click();
  await page.evaluate(() => window.app.lessons.open('3.2', 1));
  await page.getByLabel('Songs from').selectOption({ label: basename(folder) });
  await shot(page, 'own-list');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForFunction(() => window.app.lessons.stage?.ready, null, { timeout: 20_000 });
  expect(await page.locator('.deck-song strong').allTextContents()).toEqual(['Late Train', 'Paper Moon']);
  await page.evaluate(() => { window.app.home(); void window.app.saveSettings({ songsFrom: null }); });
});

test('B2 two folders of the same name become two lists, and the same folder again fills up its own', async () => {
  const { page } = run;
  await bring();
  const [here, there] = [1, 2].map((n) => join(dirname(files[0]!), `album ${n}`, 'CD 1'));
  cpSync(files[0]!, join(here!, 'Sunset Road.wav'));
  cpSync(files[1]!, join(there!, 'Late Train.wav'));
  cpSync(files[2]!, join(there!, 'Rain Dance.wav'));
  const add = (paths: string[]): Promise<string | null> => page.evaluate((x) => window.app.importSongs(x, true).then((r) => r.list), paths);
  const holds = (name: string): Promise<number> => page.evaluate((x) => window.app.library.lists.find((l) => l.name === x)!.trackIds.length, name);
  expect(await add([join(here!, 'Sunset Road.wav')])).toBe('CD 1');
  expect(await add([join(there!, 'Late Train.wav')])).toBe('CD 1 (2)');
  expect(await add(['Late Train.wav', 'Rain Dance.wav'].map((f) => join(there!, f)))).toBe('CD 1 (2)');
  expect([await holds('CD 1'), await holds('CD 1 (2)')]).toEqual([1, 2]);
  await page.evaluate(async (folder) => { const { library } = window.app; await library.remove([...library.tracks.values()].filter((t) => t.source.includes(folder)).map((t) => t.id)); await library.saveLists(library.lists.filter((l) => !l.name.startsWith('CD 1'))); }, 'album ');
});

test('B2 D1 his folder moves while the app is open: the drill starts with practice songs, and his come back with the folder', async () => {
  const { page } = run;
  await bring();
  const folder = dirname(files[0]!);
  const begin = async (): Promise<string | null> => {
    await page.evaluate(() => { window.app.home(); window.app.lessons.open('1.3', 1); void window.app.lessons.start(); });
    await page.waitForFunction(() => window.app.lessons.stage?.ready || window.app.lessons.stage?.problem, null, { timeout: 10_000 });
    return page.locator('.deck-1 .deck-song strong').textContent();
  };
  expect(OWN).toContain(await begin());
  await page.evaluate(() => window.app.home());
  renameSync(folder, `${folder}-moved`);
  try {
    expect(await begin()).not.toMatch(new RegExp(OWN.join('|')));
    await page.evaluate(() => window.app.openDesk('full'));
    await expect(page.locator('.song.missing').first()).toContainText('File missing');
    expect(await page.evaluate(() => [...window.app.library.tracks.values()].filter((t) => t.missing).map((t) => t.title).sort())).toEqual(['Jingle', ...OWN]);
    // One look was enough to know it of all of them.
    expect(run.errors.splice(0)).toEqual(['Failed to load resource: the server responded with a status of 404 (Not Found)']);
  } finally { renameSync(`${folder}-moved`, folder); }
  await page.evaluate(() => { const { desk, library } = window.app; return desk.load(0, [...library.tracks.values()].find((t) => t.title === 'Rain Dance')!.id); });
  await expect(page.locator('.song.missing')).toHaveCount(0);
  expect(OWN).toContain(await begin());
  await page.evaluate(() => window.app.home());
});

test('B2 a song that was tidied away into another folder is found again by itself', async () => {
  const { page } = run;
  await bring();
  // The song of the drill before fades out for half a second.
  await page.waitForFunction(() => !window.app.playing());
  const from = files[2]!;
  const to = join(mkdtempSync(join(ROOT, '.tmp/data/songs-')), basename(from));
  await run.app.evaluate((_, folder) => { process.env.VIBE_DJ_FOLDERS = folder; }, dirname(to));
  renameSync(from, to);
  try {
    const source = (): Promise<string> => page.evaluate(() => [...window.app.library.tracks.values()].find((t) => t.title === 'Rain Dance')!.source);
    await page.evaluate(() => window.app.library.recheck());
    expect(await source()).toBe(to);
    expect(await page.evaluate(() => { const { desk, library } = window.app; return desk.load(0, [...library.tracks.values()].find((t) => t.title === 'Rain Dance')!.id); })).toBe(true);
    // The Music folder of Windows is offered with one button, once it holds something new.
    song(join(dirname(to), 'Night Shift.wav'), 121, 0.7);
    await page.evaluate(() => window.app.openImport());
    await page.getByRole('button', { name: 'Add the new song in my Music folder' }).click();
    await expect(page.locator('.sheet-card .result')).toHaveText('One song added.', { timeout: 30_000 });
    await expect(page.getByRole('button', { name: /in my Music folder/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Close' }).click();
  } finally {
    renameSync(to, from);
    await run.app.evaluate(() => { delete process.env.VIBE_DJ_FOLDERS; });
    await page.evaluate(async () => { const { library } = window.app; await library.remove([...library.tracks.values()].filter((t) => t.title === 'Night Shift').map((t) => t.id)); await library.recheck(); });
  }
  expect(await page.evaluate(() => [...window.app.library.tracks.values()].some((t) => t.missing))).toBe(false);
});

test('D1 "Learn with" in the settings brings the practice songs back, and his own again', async () => {
  const { page } = run;
  await bring();
  const p = new Player(page);
  const pick = async (name: string): Promise<void> => {
    await p.button('Settings');
    await page.getByRole('button', { name: 'Songs and stems' }).click();
    await page.getByRole('button', { name, exact: true }).click();
    await shot(page, `learn-with-${name.toLowerCase().replace(' ', '-')}`);
    await page.evaluate(() => { window.app.home(); window.app.lessons.open('1.3', 1); });
    await p.button('Start');
    await page.waitForFunction(() => window.app.lessons.stage?.ready, null, { timeout: 20_000 });
  };
  // The songs he had put on the decks step back as well.
  await page.evaluate(() => { const { app } = window; const id = [...app.library.tracks.values()].find((t) => t.title === 'Rain Dance')!.id; return app.saveSettings({ deckSongs: [id, null] }); });
  await pick('Practice songs');
  expect((await titles()).length).toBeGreaterThan(5);
  expect(OWN).not.toContain(await page.locator('.deck-1 .deck-song strong').textContent());
  await page.evaluate(() => window.app.home());
  await pick('My songs');
  expect(OWN).toContain(await page.locator('.deck-1 .deck-song strong').textContent());
  await page.evaluate(() => window.app.home());
});
