import { describe, expect, test } from 'vitest';
import { PARTS } from '@/desk/plan';
import { syncOn } from '@/lessons/moves';
import type { Hands, Script } from '@/lessons/hands';
import type { Stage } from '@/lessons/stage';
import { other, type StarLevel } from '@/shared/types';
import { expectFail, expectPass, GOOD, playDrill, type Bot } from './rig';

const SONGS = ['night-bus-home', 'chai-and-chrome', 'corner-shop-gold', 'monsoon-letters', 'lezim-lane', 'front-row-baraat', 'glass-garden', 'last-local'];
const plan = (s: Stage, songs = SONGS): void => { songs.forEach((slug, i) => s.desk.planAdd(PARTS[Math.floor(i / 2)]!, `practice-${slug}`)); };
/** Plays songs in this order, so many beats of each. */
function* playAll(h: Hands, s: Stage, songs: string[], beats: number): Script {
  yield* h.load(0, songs[0]!); yield* h.move('crossfader', 0, 0.2); yield* h.press('1.play');
  for (const slug of songs.slice(1)) {
    const from = s.room, to = other(from);
    yield* h.load(to, slug); yield* h.move('crossfader', h.side(from), 0.2); yield* syncOn(h, to);
    yield* h.beats(from, beats);
    yield* h.startOn(to, 4, 2); yield* h.move('crossfader', h.side(to), 0.8); yield* h.wait_(0.7);
  }
}
const mixer = (songs: string[], beats: number, planned = SONGS): Bot => function* (h, s) { plan(s, planned); yield* playAll(h, s, songs, beats); };

const BAD: [string, string, string, Bot][] = [
  ['12.1', 'looks for a song while the old one runs out', 'gap', function* (h, s) {
    for (;;) { yield () => s.call?.endsWith('left') === true; yield* h.wait_(14); }
  }],
  ['12.1', 'loops and then forgets the time', 'stuck', function* (h, s) { for (;;) { yield () => s.call?.endsWith('left') === true; yield* h.press(`${s.room + 1}.loop`); yield () => s.call === 'Looping'; yield () => s.call !== 'Looping'; } }],
  ['12.2', 'only cuts', 'no blend', function* (h) { for (;;) { yield () => !h.s.changing && h.engine.decks[other(h.s.room)].track !== null && !h.s.judge.running; const to = other(h.s.room); yield* h.startOn(to, 4, 2); yield* h.move('crossfader', h.side(to), 0.1); yield* h.wait_(1.5); } }],
  ['12.2', 'cannot match tempos without Sync', 'apart', function* (h) {
    for (;;) {
      yield () => !h.s.changing && h.engine.decks[other(h.s.room)].track !== null && !h.s.judge.running;
      const to = other(h.s.room);
      yield* h.startOn(to, 4, 2); yield* h.move('crossfader', 0.5, 0.4); yield* h.beats(other(to), 16); yield* h.move('crossfader', h.side(to), 0.4); yield* h.wait_(1.5);
    }
  }],
  ['12.3', 'starts without a plan', 'no plan', function* (h) { yield* h.load(0, 'glass-garden'); yield* h.move('crossfader', 0, 0.1); for (;;) { if (!h.engine.decks[0].playing) yield* h.press('1.play'); yield* h.wait_(1); } }],
  ['12.3', 'plans five songs only', 'no plan', function* (h, s) { plan(s, SONGS.slice(0, 5)); yield* h.load(0, SONGS[0]!); yield* h.move('crossfader', 0, 0.1); for (;;) { if (!h.engine.decks[0].playing) yield* h.press('1.play'); yield* h.wait_(1); } }],
  ['12.3', 'plays the plan backwards', 'off plan', mixer([...SONGS].reverse(), 40)],
  ['12.3', 'cannot wait', 'rushed', mixer(SONGS, 2)],
  ['12.4', 'notices nothing', 'not found', function* (h) { yield* h.wait_(2000); }],
];

describe.each([1, 2, 3] as StarLevel[])('D2 level 12 at %i stars', (stars) => {
  test.each(['12.1', '12.2', '12.3', '12.4'])('%s: a good bot passes', async (id) => { expectPass(await playDrill(id, stars, undefined, GOOD(stars), { limit: 1500 })); });
  test.each(BAD)('%s: a bot that %s fails: %s', async (id, _what, code, bot) => { expectFail(await playDrill(id, stars, bot, undefined, { limit: 1800 }), code); });
});
test('12.1: half a second of silence is forgiven, and a loop makes it none', async () => {
  const { result } = await playDrill('12.1', 1);
  expect(result?.text).toMatch(/Not one second/);
});
test('12.4: the five faults are five different ones, at every star level', async () => {
  for (const stars of [1, 2, 3] as StarLevel[]) {
    const seen: string[] = [];
    const { stage } = await playDrill('12.4', stars, function* (h, s) {
      const drill = s.drill.demo!(h, s);
      for (let n = drill.next(); !n.done; n = drill.next()) { if (h.caption && !seen.includes(h.caption)) seen.push(h.caption); yield n.value; }
    });
    expect(stage.result?.passed).toBe(true); expect(seen.length).toBeGreaterThanOrEqual(6);
  }
});
test('12.3: skipping half of the plan is not following it', async () => {
  expectFail(await playDrill('12.3', 1, mixer(SONGS.filter((_, i) => i % 2 === 1), 40)), 'off plan');
});
test('12.3 follows the plan and never judges the songs in it', async () => {
  // Fast songs first, slow ones at the peak: his business.
  const odd = ['last-local', 'glass-garden', 'front-row-baraat', 'lezim-lane', 'night-bus-home', 'chai-and-chrome', 'monsoon-letters', 'corner-shop-gold'];
  expectPass(await playDrill('12.3', 3, mixer(odd, 40, odd), undefined, { limit: 1500 }));
});
