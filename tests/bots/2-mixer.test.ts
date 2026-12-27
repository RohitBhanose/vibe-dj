import { describe, test } from 'vitest';
import { ready, syncedBlend } from '@/lessons/bedroom';
import type { Hands } from '@/lessons/hands';
import { cleanBlend } from '@/lessons/mixer';
import { at } from '@/lessons/pair';
import { other, type StarLevel } from '@/shared/types';
import { expectFail, expectPass, GOOD, playDrill, wobbly, type Bot } from './rig';

const LEVELS = ['4.1', '4.2', '4.3', '4.4'];

/** Swap the bass with so many beats from the one, and so many beats between the two knobs. Negative: the new one opens first. */
const swap = (off: number, between: number): Bot => function* (h) {
  for (;;) {
    const old = h.engine.bassOpen(0) > 0.5 ? 0 : 1;
    const [first, second] = between < 0 ? [at(other(old), 'low'), at(old, 'low')] : [at(old, 'low'), at(other(old), 'low')];
    yield* h.beat(old, h.line(old, 4, 5) + off);
    yield* h.move(first, between < 0 ? 0.5 : 0, 0.1);
    yield* h.beats(old, Math.abs(between));
    yield* h.move(second, between < 0 ? 0 : 0.5, 0.1);
    yield* h.beats(old, 3);
  }
};
/** A blend with Sync in which the old song goes through the filter. */
const filtered = (to: number, beats: number): Bot => function* (h: Hands) {
  for (;;) {
    yield ready(h);
    const old = h.s.room, fresh = other(old);
    yield* h.press(at(fresh, 'sync'));
    yield* h.startOn(fresh, 32, 3);
    yield* h.glide('crossfader', 0.5, old, 2);
    yield* h.glide(at(old, 'filter'), to, old, beats);
    yield* h.glide('crossfader', h.side(fresh), old, 2);
    yield* h.wait_(0.8);
  }
};

const BAD: [string, string, string, Bot][] = [
  ['4.1', 'turns it up a little and is content', 'off', function* (h) { for (;;) { yield* h.move('2.gain', 0.52 + h.s.random() * 0.03, 0.3); yield* h.wait_(7); } }],
  ['4.1', 'turns everything up', 'clip', function* (h) { yield* h.move('crossfader', 0.5, 0.3); yield* h.move('master', 1, 0.3); for (;;) { yield* h.move('2.gain', 1, 0.3); yield* h.wait_(2); yield* h.move('2.gain', 0.98, 0.3); yield* h.wait_(2); } }],
  ['4.2', 'opens the new bass four beats early', 'both open', swap(-4, -4)],
  ['4.2', 'swaps on beat 3', 'off the one', swap(1.6, 0.2)],
  ['4.2', 'leaves the room without bass', 'hole', swap(-3, 3.4)],
  ['4.3', 'slams the filter shut', 'too fast', filtered(1, 2)],
  ['4.3', 'takes ten bars', 'too slow', filtered(1, 40)],
  ['4.3', 'stops halfway', 'not shut', filtered(0.66, 14)],
  ['4.3', 'forgets the filter', 'not shut', function* (h) { for (;;) yield* syncedBlend(h, 24); }],
  ['4.4', 'keeps both basses', 'two basses', function* (h) { for (;;) { yield ready(h); const fresh = other(h.s.room); yield* h.move(at(fresh, 'gain'), h.engine.decks[fresh].track!.id.includes('boats') ? 0.8333 : 0.5, 0.2); yield* syncedBlend(h, 24); } }],
  ['4.4', 'cuts after two bars', 'too short', function* (h) { for (;;) yield* cleanBlend(h, 9); }],
  ['4.4', 'never touches Gain', 'loudness', function* (h) {
    for (;;) {
      yield ready(h);
      const old = h.s.room, fresh = other(old);
      yield* h.move(at(fresh, 'low'), 0, 0.2); yield* h.press(at(fresh, 'sync')); yield* h.startOn(fresh, 32, 3); yield* h.glide('crossfader', 0.5, old, 2);
      yield* h.beats(old, 8); yield* h.move(at(old, 'low'), 0, 0.1); yield* h.move(at(fresh, 'low'), 0.5, 0.1); yield* h.beats(old, 10); yield* h.glide('crossfader', h.side(fresh), old, 2); yield* h.wait_(0.8);
    }
  }],
];

describe.each<StarLevel>([1, 2, 3])('D2 level 4 at %i stars', (stars) => {
  test.each(LEVELS)('%s: the good bot passes', async (id) => { expectPass(await playDrill(id, stars, undefined, GOOD(stars * 31))); });
  test.each(BAD)('%s: a bot that %s fails with "%s"', async (id, _what, code, bot) => { expectFail(await playDrill(id, stars, bot, wobbly(5)), code); });
});
