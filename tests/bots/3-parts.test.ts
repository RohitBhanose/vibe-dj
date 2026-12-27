import { describe, expect, test } from 'vitest';
import { padPage } from '@/lessons/moves';
import type { StarLevel } from '@/shared/types';
import { expectFail, expectPass, GOOD, playDrill, wobbly, type Bot } from './rig';

const LEVELS = ['8.1', '8.2', '8.3', '8.4'];

/** Mutes the voice on a line and brings it back so many beats later. */
const hush = (beats: number): Bot => function* (h) {
  yield* padPage(h, 0, 'stems');
  for (;;) {
    yield* h.pressOnLine('1.pad1', 0, 4, 3);
    yield* h.beats(0, beats - 0.3);
    if (h.engine.decks[0].stems.vocal) continue;
    yield* h.press('1.pad1');
    yield* h.beats(0, 3);
  }
};
const shooter = (off: number, pad = 0): Bot => function* (h, s) {
  yield* padPage(h, 0, 'sampler');
  for (;;) {
    yield () => s.call !== null;
    const slot = Number(s.call!.slice(4, 5)) - 1;
    yield* h.pressOnLine(`1.pad${((slot + pad) % 8) + 1}`, 0, 4, 2.2, (-off * 60) / 122);
    yield () => s.call === null;
  }
};
/** Gets a mashup going, then changes something every so many beats, beside the line. */
const changer = (every: number, off: number): Bot => function* (h) {
  yield* padPage(h, 1, 'stems');
  yield* h.press('2.pad5');
  yield* padPage(h, 0, 'stems');
  yield* h.move('crossfader', 0.5, 0.5);
  for (;;) { yield* h.pressOnLine('1.pad4', 0, 4, every > 8 ? 2 : every, (-off * 60) / 120); if (every > 8) yield* h.beats(0, every - 3); }
};

const BAD: [string, string, string, Bot][] = [
  ['8.1', 'cannot stand the silence', 'too short', hush(4)],
  ['8.1', 'forgets to count', 'too long', hush(12)],
  ['8.1', 'leaves her out for good', 'too long', function* (h) { yield* padPage(h, 0, 'stems'); for (;;) { if (h.engine.decks[0].stems.vocal) yield* h.press('1.pad1'); yield* h.beats(0, 4); } }],
  ['8.1', 'comes back two beats beside the one', 'off the one', hush(9.45)],
  ['8.1', 'takes out the drums', 'wrong part', function* (h) { yield* padPage(h, 0, 'stems'); for (;;) { yield* h.press('1.pad2'); yield* h.beats(0, 4); } }],
  ['8.2', 'leaves both singers in', 'two voices', function* (h) {
    yield* padPage(h, 1, 'stems'); yield* h.press('2.pad5');
    if (h.s.controls.visible('2.sync')) yield* h.press('2.sync');
    yield* h.startOn(1, 4, 3); yield* h.move('crossfader', 0.5, 0.5); yield* h.wait_(2000);
  }],
  ['8.2', 'never matches the tempo', 'apart', function* (h) {
    yield* padPage(h, 0, 'stems'); yield* h.press('1.pad1'); yield* padPage(h, 1, 'stems'); yield* h.press('2.pad5');
    yield* h.startOn(1, 4, 3); yield* h.move('crossfader', 0.5, 0.5); yield* h.wait_(2000);
  }],
  ['8.2', 'closes the crossfader too soon', 'let go', function* (h) {
    yield* padPage(h, 0, 'stems'); yield* h.press('1.pad1'); yield* padPage(h, 1, 'stems'); yield* h.press('2.pad5');
    if (h.s.controls.visible('2.sync')) yield* h.press('2.sync'); else yield* h.move('2.pitch', 0.5 + (120 / 124 - 1) * 100 / 16, 0.4);
    yield* h.startOn(1, 4, 3); if (!h.s.controls.visible('2.sync')) yield* h.tighten(1, 5, 1);
    for (;;) { yield* h.move('crossfader', 0.5, 0.2); yield* h.beats(0, 6); yield* h.move('crossfader', 0, 0.2); yield* h.beats(0, 4); }
  }],
  ['8.3', 'presses the pad beside it', 'wrong pad', shooter(0, 1)],
  ['8.3', 'comes a beat and a half late', 'late', shooter(1.4)],
  ['8.3', 'cannot wait', 'early', shooter(-1.4)],
  ['8.3', 'only listens', 'late', function* (h) { yield* padPage(h, 0, 'sampler'); yield* h.wait_(2000); }],
  ['8.4', 'changes things between the lines', 'off the line', changer(6, 2)],
  ['8.4', 'changes one thing and waits', 'too slow', changer(40, 0)],
];

describe.each<StarLevel>([1, 2, 3])('D2 level 8 at %i stars', (stars) => {
  test.each(LEVELS)('%s: the good bot passes', async (id) => { expectPass(await playDrill(id, stars, undefined, GOOD(stars * 41))); });
  test.each(BAD)('%s: a bot that %s fails with "%s"', async (id, _what, code, bot) => { expectFail(await playDrill(id, stars, bot, wobbly(5)), code); });
});

test('8.4: changes nobody hears do not count', async () => {
  const { stage, result } = await playDrill('8.4', 1, function* (h) { yield* padPage(h, 0, 'stems'); for (;;) { yield* h.pressOnLine('1.pad4', 0, 4, 5); } }, wobbly(5), { limit: 60 });
  expect(result).toBeNull();
  expect(stage.count).toBe(0);
});
