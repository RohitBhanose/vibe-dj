import { describe, expect, test } from 'vitest';
import { practiceTrack } from '@/desk/library';
import { gridFault } from '@/lessons/prep';
import { scaleGrid, shiftGrid, simpleGrid } from '@/shared/music';
import type { StarLevel, Track } from '@/shared/types';
import { expectFail, expectPass, playDrill, type Bot } from './rig';

/** Songs of his own, not looked at yet. */
const own = (count: number, ready = 0): Track[] => Array.from({ length: count }, (_, i) => {
  const grid = simpleGrid(100 + i / 2, 0.4);
  const hotCues = Array.from({ length: 8 }, (_x, k) => (i < ready && k < 2 ? { time: 10 * k + 1 } : null));
  return { ...practiceTrack('glass-garden'), id: `own-${i}`, source: `C:/music/${i}.mp3`, title: `Song ${i}`, gridChecked: i < ready, hotCues, analysis: { grid, drifts: false, key: '8A', loudness: -14, lufs: -14, peak: 0.6 } };
});
/** Checks the grid and sets cues, song after song. */
const prepares = (cues: number, checks = true): Bot => function* (h, s) {
  for (const song of [...s.library.tracks.values()].filter((t) => !t.source.startsWith('practice:'))) {
    yield* h.loadId(0, song.id);
    if (checks) { s.desk.openGrid(0); yield* h.press('grid-checked'); yield* h.press('grid-close'); }
    for (let i = 0; i < cues; i++) { h.engine.seek(0, 5 + i * 30); yield* h.press(`1.pad${i + 1}`); }
  }
  yield* h.wait_(0.5);
  s.choose(0);
};
const count: Bot = function* (h, s) { yield* h.wait_(1); s.choose(0); };

describe.each([1, 2, 3] as StarLevel[])('D2 level 10 at %i stars', (stars) => {
  test.each(['10.1', '10.2', '10.3'])('%s: a good bot passes', async (id) => { expectPass(await playDrill(id, stars)); });
  test('10.4: a good bot passes', async () => { expectPass(await playDrill('10.4', stars, prepares(2), undefined, { own: own(42), limit: 1500 })); });

  test('10.1: marking it as checked without listening fails on the tempo', async () => {
    expectFail(await playDrill('10.1', stars, function* (h) { for (;;) { yield* h.press('grid-checked'); yield* h.wait_(1); } }), 'tempo');
  });
  test('10.1: only doubling the tempo leaves the one in the wrong place', async () => {
    expectFail(await playDrill('10.1', stars, function* (h) { yield* h.press('grid-double'); for (;;) { yield* h.press('grid-checked'); yield* h.wait_(1); } }), 'one');
  });
  test('10.2: loading whatever is selected brings the wrong song', async () => {
    expectFail(await playDrill('10.2', stars, function* (h, s) {
      const worst = (): string => s.library.shown().find((t) => !fits(s.call!, t, s.library.shown()))!.id;
      for (;;) { yield () => s.call !== null; yield* h.loadId(0, worst()); yield () => s.call === null; }
    }), 'wrong song');
  });
  test('10.2: scrolling without a plan is too slow', async () => { expectFail(await playDrill('10.2', stars, function* (h) { yield* h.wait_(2000); }), 'too slow'); });
  test('10.3: each missing part has its own answer', async () => {
    const limit = 400;
    expectFail(await playDrill('10.3', stars, function* (h) { yield* h.wait_(2000); }, undefined, { limit }), 'no list');
    expectFail(await playDrill('10.3', stars, function* (h, s) { const l = s.library.addList('Two', 'list'); s.library.addToList(l.id, ['practice-glass-garden', 'practice-last-local']); yield* h.wait_(2000); }, undefined, { limit }), 'short list');
    const four = ['practice-glass-garden', 'practice-last-local', 'practice-lezim-lane', 'practice-paper-boats'];
    expectFail(await playDrill('10.3', stars, function* (h, s) { const l = s.library.addList('Four', 'list'); s.library.addToList(l.id, four); yield* h.wait_(2000); }, undefined, { limit }), 'no energy');
    expectFail(await playDrill('10.3', stars, function* (h, s) {
      const l = s.library.addList('Four', 'list'); s.library.addToList(l.id, four);
      for (const id of four) s.library.update(id, { energy: 3 });
      // A folder that nothing falls into is no folder yet.
      s.library.addList('Empty', 'filter', 'bpm 300-310');
      yield* h.wait_(2000);
    }, undefined, { limit }), 'no folder');
  });
  test('10.4: saying it is done too early tells what is missing', async () => {
    expectFail(await playDrill('10.4', stars, count), 'no songs');
    expectFail(await playDrill('10.4', stars, prepares(1), undefined, { own: own(3) }), 'too few cues');
    expectFail(await playDrill('10.4', stars, prepares(2, false), undefined, { own: own(3) }), 'grid unchecked');
    expectFail(await playDrill('10.4', stars, prepares(2), undefined, { own: own(3) }), 'too few songs');
  });
});

/** Does a song answer the request that is on the card? Read here a second time from its words. `all` is what he can see. */
function fits(call: string, t: Track, all: Track[]): boolean {
  const request = call.replace(/\. \d+ s$/, '');
  const bpm = t.analysis?.grid.bpm;
  const title = /^Load "(.+)"$/.exec(request);
  if (title) return t.title === title[1];
  const artist = /^Load a song by (.+)$/.exec(request);
  if (artist) return t.artist === artist[1];
  const range = /^Sort by BPM and load one between (\d+) and (\d+)$/.exec(request);
  if (range) return bpm !== undefined && bpm >= Number(range[1]) - 0.05 && bpm <= Number(range[2]) + 0.05;
  const end = /^Load the song with the (lowest|highest) BPM$/.exec(request);
  if (!end) throw new Error(`Unknown request: ${call}`);
  const bpms = all.flatMap((x) => x.analysis?.grid.bpm ?? []);
  return bpm !== undefined && bpm.toFixed(1) === (end[1] === 'lowest' ? Math.min(...bpms) : Math.max(...bpms)).toFixed(1);
}

/** His songs, each with its own title, artist and tempo unless changed. */
const collection = (count: number, change: (i: number) => Partial<Track> = () => ({}), bpm = (i: number): number => 92 + i * 9): Track[] =>
  Array.from({ length: count }, (_, i) => ({ ...own(count)[i]!, title: `Tune ${'ABCDEFGHIJ'[i]}`, artist: `Singer ${'ABCDEFGHIJ'[i]}`, genre: '', duration: 400, analysis: { ...own(1)[0]!.analysis!, grid: simpleGrid(bpm(i), 0.4) }, ...change(i) }));

/** Answers every request from the words on the card, with the last song that fits, and keeps what was asked. */
const answers = (asked: string[]): Bot => function* (h, s) {
  while (!s.result) {
    yield () => s.call !== null || s.result !== null;
    if (!s.call) return;
    const call = s.call, all = s.library.shown().filter((t) => !t.missing);
    asked.push(call.replace(/\. \d+ s$/, ''));
    const song = all.filter((t) => fits(call, t, all)).at(-1)!;
    yield* h.loadId(s.engine.decks[0].track ? 1 : 0, song.id);
    yield () => s.call === null || s.result !== null;
  }
};
const KINDS = [/^Load "/, /^Load a song by /, /the lowest BPM$/, /the highest BPM$/, /^Sort by BPM and load one between/];

describe.each([1, 2, 3] as StarLevel[])('10.2 at %i stars', (stars) => {
  test('asks for a title, an artist, the lowest and the highest BPM and a range, each to be found in the browser', async () => {
    const asked: string[] = [];
    expectPass(await playDrill('10.2', stars, answers(asked), undefined, { own: collection(8) }));
    expect(asked).toHaveLength(5);
    for (const kind of KINDS) expect(asked.filter((a) => kind.test(a)), asked.join()).toHaveLength(1);
  });
  test('four songs with no artist and no genre: the demo passes and no artist is asked for', async () => {
    const songs = collection(4, () => ({ artist: '' }));
    expectPass(await playDrill('10.2', stars, undefined, undefined, { own: songs }));
    const asked: string[] = [];
    expectPass(await playDrill('10.2', stars, answers(asked), undefined, { own: songs }));
    expect(asked.filter((a) => KINDS[1]!.test(a))).toEqual([]);
  });
  test('four songs at one tempo by one artist: only titles can be asked for', async () => {
    const songs = collection(4, () => ({ artist: 'Singer' }), () => 120);
    expectPass(await playDrill('10.2', stars, undefined, undefined, { own: songs }));
    const asked: string[] = [];
    expectPass(await playDrill('10.2', stars, answers(asked), undefined, { own: songs }));
    expect(asked.filter((a) => !KINDS[0]!.test(a))).toEqual([]);
  });
  test('two songs with one title: either of them is right', async () => {
    const songs = collection(6, (i) => ({ title: `Tune ${i % 3}` }));
    expectPass(await playDrill('10.2', stars, answers([]), undefined, { own: songs }));
    expectPass(await playDrill('10.2', stars, undefined, undefined, { own: songs }));
  });
});

test('10.2: a song whose file has moved is not asked for, and does not count as the lowest', async () => {
  const songs = collection(8, (i) => ({ missing: i === 0 }));
  expectPass(await playDrill('10.2', 1, answers([]), undefined, { own: songs, look: (s) => { expect(s.call ?? '').not.toContain('Tune A'); } }));
});

test('B3 a grid passes at 24 ms and 0.29 BPM, and not beyond', () => {
  const truth = simpleGrid(120, 0.5);
  expect(gridFault(truth, truth)).toBeNull();
  expect(gridFault(truth, shiftGrid(truth, 0.024))).toBeNull(); expect(gridFault(truth, shiftGrid(truth, -0.024))).toBeNull();
  expect(gridFault(truth, shiftGrid(truth, 0.027))).toMatchObject({ code: 'one' }); expect(gridFault(truth, shiftGrid(truth, -0.027))).toMatchObject({ code: 'one' });
  expect(gridFault(truth, { ...truth, bpm: 120.29 })).toBeNull(); expect(gridFault(truth, { ...truth, bpm: 119.69 })).toMatchObject({ code: 'tempo' });
  expect(gridFault(truth, shiftGrid(truth, 0.5))!.text).toContain('beat 2');
  expect(gridFault(truth, scaleGrid(truth, 0.5))!.text).toContain('Double'); expect(gridFault(truth, scaleGrid(truth, 2))!.text).toContain('Halve');
  // Four beats further on is still the one.
  expect(gridFault(truth, shiftGrid(truth, 2))).toBeNull();
});
test('what a demo changes in his collection is put back', async () => {
  const { stage } = await playDrill('10.3', 1, undefined, undefined, { showing: true });
  expect(stage.result?.passed).toBe(true); expect(stage.library.lists).toEqual([]);
  expect([...stage.library.tracks.values()].every((t) => t.energy === null)).toBe(true);
});
