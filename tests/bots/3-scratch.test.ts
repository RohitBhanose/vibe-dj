import { describe, expect, test } from 'vitest';
import type { Hands } from '@/lessons/hands';
import type { StarLevel } from '@/shared/types';
import { expectFail, expectPass, GOOD, playDrill, wobbly, type Bot } from './rig';

const LEVELS = ['9.1', '9.2', '9.3', '9.4', '9.5'];

/** Moves the record to and fro, so many turns a beat and so far beside the grid, for as long as it takes. */
const rub = (perBeat: number, shift = 0): Bot => function* (h) { yield* h.scratch(1, () => (Math.floor(h.engine.beat(0)! * perBeat - shift) % 2 === 0 ? 1 : -1)); };
/** The same in bursts of some beats with a rest in between. */
const bursts = (perBeat: number, beats: number): Bot => function* (h) {
  for (;;) {
    const until = h.engine.now() + (beats * 60) / 92;
    yield* h.scratch(1, () => (h.engine.now() > until ? null : Math.floor(h.engine.beat(0)! * perBeat) % 2 === 0 ? 1 : -1));
    yield* h.beats(0, 2.5);
  }
};
/** Long moves of some beats each way, with the fader tapped so many times on the way out and shut on the way back. */
const pulls = (beats: number, taps: number): Bot => function* (h: Hands) {
  let shut = false;
  yield* h.scratch(1, () => {
    const at = h.engine.beat(0)! % (beats + 1);
    const close = at >= beats || (taps > 0 && at > 0.1 && ((at / beats) * (taps + 0.5)) % 1 > 0.7);
    if (close !== shut) { shut = close; h.hold2('crossfader_cut', 1, close); }
    return at < beats ? 0.6 : -0.6 * beats;
  });
};

const BAD: [string, string, string, Bot][] = [
  ['9.1', 'turns between the half beats', 'off the half', rub(2, 0.5)],
  ['9.1', 'turns twice as often', 'off the half', rub(4)],
  ['9.1', 'keeps its own time', 'off the half', rub(2.3)],
  ['9.2', 'moves too slowly', 'too slow', bursts(2, 5)],
  ['9.2', 'gives up after two beats', 'too short', bursts(8, 2)],
  ['9.3', 'pulls back in one piece', 'no stop', rub(1)],
  ['9.4', 'forgets the fader', 'heard', rub(1)],
  ['9.4', 'never opens the fader', 'never open', function* (h) { h.hold2('crossfader_cut', 1, true); yield* h.scratch(1, () => (Math.floor(h.engine.beat(0)!) % 2 === 0 ? 1 : -1)); }],
  ['9.5', 'leaves the fader alone', 'not chopped', pulls(2, 0)],
  ['9.5', 'taps once', 'not chopped', pulls(2, 1)],
  ['9.5', 'moves too fast', 'too short', rub(2)],
];

describe.each<StarLevel>([1, 2, 3])('D2 level 9 at %i stars', (stars) => {
  test.each(LEVELS)('%s: the good bot passes', async (id) => { expectPass(await playDrill(id, stars, undefined, GOOD(stars * 43))); });
  test.each(BAD)('%s: a bot that %s fails with "%s"', async (id, _what, code, bot) => { expectFail(await playDrill(id, stars, bot, wobbly(5)), code); });
});

test('9.1: turning only once a beat does not count, and he is told', async () => {
  const { stage, result } = await playDrill('9.1', 1, rub(1), wobbly(5), { limit: 40 });
  expect(result).toBeNull();
  expect(stage.count).toBe(0);
});
