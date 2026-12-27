import { describe, expect, test } from 'vitest';
import { ready } from '@/lessons/bedroom';
import type { Hands, Script } from '@/lessons/hands';
import { backspin, cut, echoOut, filterFade } from '@/lessons/moves';
import { at, pitchAt } from '@/lessons/pair';
import { AUDIO } from '@/shared/tuning';
import { other, type StarLevel } from '@/shared/types';
import { expectFail, expectPass, GOOD, playDrill, wobbly, type Bot } from './rig';

const LEVELS = ['7.1', '7.2', '7.3', '7.4', '7.5', '7.6'];

const always = (move: (h: Hands) => Script): Bot => function* (h) { for (;;) yield* move(h); };
/** Release and start, each so many beats beside the one. */
const release = (button: string, letGo: number, start: number): Bot => function* (h) {
  for (;;) {
    yield ready(h);
    const from = h.s.room, to = other(from);
    yield* h.move('crossfader', 0.5, 0.4);
    const line = h.line(from, 4, 8);
    const due = h.engine.now() + ((line + start - h.engine.beat(from)!) * 60) / h.engine.bpm(from)! - AUDIO.startLead;
    yield* h.beat(from, line + letGo);
    h.tapNow(at(from, button));
    yield () => h.engine.now() >= due;
    h.tapNow(at(to, 'play'));
    yield* h.wait_(1);
  }
};
/** Runs the new song from its place before the drop and crosses over so many beats beside it. */
const dropper = (off: number, seconds = 0.08, size = 32): Bot => function* (h) {
  for (;;) {
    yield ready(h);
    const from = h.s.room, to = other(from);
    yield* h.press(at(to, 'sync'));
    yield* h.startOn(to, size, 3);
    yield* h.reach('crossfader');
    yield* h.beat(to, 128 + off, seconds / 2);
    yield* h.move('crossfader', h.side(to), seconds);
    yield* h.wait_(1.2);
  }
};
const jumper = (wait: number, sync = false): Bot => function* (h, s) {
  for (;;) {
    yield () => h.engine.decks[0].playing && s.room === 0 && h.engine.decks[1].track !== null && !h.engine.decks[1].playing && !s.desk.busy && h.engine.crossfader < 0.1;
    yield* h.move('crossfader', 0.5, 0.3);
    if (sync) yield* h.press('2.sync');
    if (wait < 0) { yield* h.press('2.play'); yield* h.wait_(-wait); yield* h.press('1.stop'); } else { yield* h.press('1.stop'); yield* h.wait_(wait); yield* h.press('2.play'); }
    yield* h.wait_(1);
  }
};
/** Climbs evenly, or in so many steps, and starts over after every slip. */
const rider = (beats: number, steps = 0): Bot => function* (h, s) {
  yield* h.reach('1.pitch');
  for (;;) {
    const { misses } = s;
    yield* h.wait_(2.5);
    const start = h.engine.now();
    yield () => {
      if (s.misses !== misses) return true;
      const part = Math.min(1, (h.engine.now() - start) / (beats * 0.6));
      h.s.controls.get('1.pitch').set(pitchAt(h, 0, 8 * (steps > 0 ? Math.ceil(part * steps) / steps : part)));
      return false;
    };
  }
};

const BAD: [string, string, string, Bot][] = [
  ['7.1', 'forgets the echo', 'no echo', always((h) => cut(h, 4))],
  ['7.1', 'starts between two bars', 'off the one', release('echoout', 0, 1.6)],
  ['7.1', 'waits until the echo is over', 'too late', release('echoout', 0, 6.4)],
  ['7.1', 'leaves a hole after the echo', 'gap', release('echoout', 0, 8)],
  ['7.2', 'blends instead', 'too slow', dropper(0, 2)],
  ['7.2', 'jumps a bar early', 'early', dropper(-4)],
  ['7.2', 'jumps two beats late', 'late', dropper(2)],
  ['7.2', 'starts the new song off the bar', 'off the bar', function* (h) {
    for (;;) {
      yield ready(h);
      const from = h.s.room, to = other(from);
      yield* h.press(at(to, 'sync'));
      yield* h.pressAt(at(to, 'play'), from, h.line(from, 4, 4) + 2, AUDIO.startLead);
      yield* h.reach('crossfader');
      yield* h.beat(to, 128, 0.04);
      yield* h.move('crossfader', h.side(to), 0.08);
      yield* h.wait_(1.2);
    }
  }],
  ['7.3', 'uses the echo', 'no backspin', always(echoOut)],
  ['7.1', 'lets both play on before the echo', 'too long', function* (h) { for (;;) { yield ready(h); const from = h.s.room, to = other(from); yield* h.press(at(to, 'sync')); yield* h.startOn(to, 4, 3); yield* h.move('crossfader', 0.5, 0.3); yield* h.beats(to, 10); yield* h.press(at(from, 'echoout')); yield* h.wait_(1.5); } }],
  ['7.3', 'spins and starts a beat and a half late', 'off the one', release('backspin', 0, 1.5)],
  ['7.3', 'lets the silence stand', 'gap', release('backspin', -2, 4)],
  ['7.4', 'blends the two tempos', 'blend', jumper(-3)],
  ['7.4', 'takes a long breath', 'gap', jumper(3.4)],
  ['7.4', 'presses Sync', 'stretched', jumper(0.2, true)],
  ['7.4', 'forgets the second song', 'gap', function* (h) { for (;;) { yield () => h.engine.decks[0].playing; yield* h.wait_(1); yield* h.press('1.stop'); yield () => h.engine.decks[0].playing; } }],
  ['7.5', 'takes the slider there at once', 'obvious', rider(8)],
  ['7.5', 'climbs in four big steps', 'obvious', rider(64, 4)],
  ['7.5', 'takes twice as long', 'too slow', rider(140)],
  ['7.6', 'answers everything with a filter fade', 'wrong move', always((h) => filterFade(h, 4))],
  ['7.6', 'answers everything with a backspin', 'wrong move', always(backspin)],
];

describe.each<StarLevel>([1, 2, 3])('D2 level 7 at %i stars', (stars) => {
  test.each(LEVELS)('%s: the good bot passes', async (id) => { expectPass(await playDrill(id, stars, undefined, GOOD(stars * 37))); });
  test.each(BAD)('%s: a bot that %s fails with "%s"', async (id, _what, code, bot) => { expectFail(await playDrill(id, stars, bot, wobbly(5)), code); });
});

describe('7.5 and 7.6 in detail', () => {
  test('a ride that hurries but stays smooth is too fast', async () => { expectFail(await playDrill('7.5', 1, rider(42), wobbly(5)), 'too fast'); });
  test('somebody who does not know what to do runs out of time from two stars on', async () => { expectFail(await playDrill('7.6', 2, function* (h) { yield* h.wait_(2000); }, wobbly(5)), 'slow'); });
  test('the six calls come in a different order each time', async () => {
    const orders = await Promise.all([1, 2, 3, 4].map(async (seed) => { const calls: string[] = []; await playDrill('7.6', 1, function* (_h, s) { for (;;) { if (s.call && calls[calls.length - 1] !== s.call) calls.push(s.call); yield () => s.call !== calls[calls.length - 1]; } }, wobbly(5), { seed, limit: 1 }); return calls[0]; }));
    expect(new Set(orders).size).toBeGreaterThan(1);
  });
});
