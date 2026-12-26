import { describe, test } from 'vitest';
import { syncedBlend } from '@/lessons/bedroom';
import { other, type StarLevel } from '@/shared/types';
import { expectFail, expectPass, GOOD, playDrill, wobbly, type Bot } from './rig';

const STARS: StarLevel[] = [1, 2, 3];
const LEVELS = ['1.1', '1.2', '1.3', '2.1', '2.2', '2.3', '3.1', '3.2', '3.3'];

/** What goes wrong, and the reason the drill must give for it. */
const BAD: [string, string, string, Bot][] = [
  ['1.1', 'stops after three beats', 'too soon', function* (h) { for (;;) { yield* h.press('1.play'); yield* h.wait_(2); yield* h.press('1.cue'); yield* h.wait_(0.3); } }],
  ['1.1', 'uses Pause instead of Cue', 'paused', function* (h) { for (;;) { yield* h.press('1.play'); yield* h.wait_(7); yield* h.press('1.play'); yield* h.wait_(0.3); } }],
  ['1.2', 'never pauses before Cue', 'not marked', function* (h) { for (;;) { yield* h.press('1.play'); yield* h.wait_(2); yield* h.press('1.cue'); yield* h.wait_(0.3); } }],
  ['1.2', 'comes back with Pause', 'paused', function* (h) { yield* h.press('1.play'); yield* h.wait_(2); yield* h.press('1.play'); yield* h.press('1.cue'); for (;;) { yield* h.press('1.play'); yield* h.wait_(2); yield* h.press('1.play'); yield* h.wait_(0.3); } }],
  ['1.3', 'stops the old song first', 'gap', function* (h) { for (;;) { const from = h.s.room, to = other(from); yield* h.press(`${from + 1}.play`); yield* h.wait_(0.8); yield* h.press(`${to + 1}.play`); yield* h.move('crossfader', h.side(to), 0.4); yield* h.wait_(1); } }],
  ['2.1', 'taps on beat 2', 'wrong beat', function* (h, s) { for (let b = h.line(0, 4); ; b += 4) { yield* h.beat(0, b + 1); s.tap(h.engine.now()); } }],
  ['2.1', 'drags behind', 'late', function* (h, s) { for (let b = h.line(0, 4); ; b += 4) { yield* h.beat(0, b, -0.2); s.tap(h.engine.now()); } }],
  ['2.1', 'rushes ahead', 'early', function* (h, s) { for (let b = h.line(0, 4); ; b += 4) { yield* h.beat(0, b, 0.2); s.tap(h.engine.now()); } }],
  ['2.2', 'taps every fourth bar', 'late', function* (h, s) { for (let b = h.line(0, 32) + 12; ; b += 32) { yield* h.beat(0, b); s.tap(h.engine.now()); } }],
  ['2.2', 'comes two beats too soon', 'early', function* (h, s) { for (let b = h.line(0, 32, 4) - 2; ; b += 32) { yield* h.beat(0, b); s.tap(h.engine.now()); } }],
  ['2.3', 'presses 200 ms late', 'late', function* (h) { for (;;) { yield () => !h.engine.decks[1].playing; yield* h.pressAt('2.play', 0, h.line(0, 4, 2), -0.2); yield* h.wait_(0.5); } }],
  ['2.3', 'counts from the wrong beat', 'wrong beat', function* (h) { for (;;) { yield () => !h.engine.decks[1].playing; yield* h.pressAt('2.play', 0, h.line(0, 4, 2) + 2, 0.012); yield* h.wait_(0.5); } }],
  ['3.1', 'forgets Sync', 'no sync', function* (h) { for (;;) { yield () => !h.s.desk.busy && !h.s.judge.running && !h.engine.decks[other(h.s.room)].playing && h.engine.decks[other(h.s.room)].track !== null; const from = h.s.room, to = other(from); yield* h.startOn(to, 4); yield* h.move('crossfader', 0.5, 1); yield* h.wait_(9); yield* h.move('crossfader', h.side(to), 1); yield* h.wait_(1); } }],
  ['3.1', 'starts on beat 3', 'not on the one', function* (h) { for (;;) { yield () => !h.s.desk.busy && !h.s.judge.running && !h.engine.decks[other(h.s.room)].playing && h.engine.decks[other(h.s.room)].track !== null; const from = h.s.room, to = other(from); yield* h.press(`${to + 1}.sync`); yield* h.pressAt(`${to + 1}.play`, from, h.line(from, 4) + 2, 0.012); yield* h.move('crossfader', 0.5, 1); yield* h.wait_(9); yield* h.move('crossfader', h.side(to), 1); yield* h.wait_(1); } }],
  ['3.1', 'rushes across', 'too short', function* (h) { for (;;) yield* syncedBlend(h, 9, 4); }],
  ['3.2', 'rushes across', 'too short', function* (h) { for (;;) yield* syncedBlend(h, 9); }],
  ['3.2', 'cannot let go', 'too long', function* (h) { for (;;) yield* syncedBlend(h, 56); }],
  ['3.3', 'ignores the phrase', 'off the phrase', function* (h) { for (;;) { yield () => !h.s.desk.busy && !h.s.judge.running && !h.engine.decks[other(h.s.room)].playing && h.engine.decks[other(h.s.room)].track !== null; const from = h.s.room, to = other(from); yield* h.press(`${to + 1}.sync`); yield* h.pressAt(`${to + 1}.play`, from, h.line(from, 32, 10) - 8, 0.012); yield* h.move('crossfader', 0.5, 1); yield* h.wait_(9); yield* h.move('crossfader', h.side(to), 1); yield* h.wait_(1); } }],
];

describe.each(STARS)('D2 stage 1 at %i stars', (stars) => {
  test.each(LEVELS)('%s: the good bot passes', async (id) => { expectPass(await playDrill(id, stars, undefined, GOOD(stars * 31))); });
  test.each(BAD)('%s: a bot that %s fails with "%s"', async (id, _what, code, bot) => { expectFail(await playDrill(id, stars, bot, wobbly(5)), code); });
});
