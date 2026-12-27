import { describe, expect, test } from 'vitest';
import { ready } from '@/lessons/bedroom';
import { singsIn } from '@/lessons/loops';
import { at } from '@/lessons/pair';
import { other, type StarLevel } from '@/shared/types';
import { expectFail, expectPass, GOOD, playDrill, wobbly, type Bot } from './rig';

const LEVELS = ['6.1', '6.2', '6.3', '6.4', '6.5'];

/** Loop, hold for some beats, halve so many times, and leave so far off the beat. */
const looper = (held: number, halves: number, off: number): Bot => function* (h) {
  for (;;) {
    yield* h.pressAt('1.loop', 0, h.line(0, 4, 3));
    yield* h.beats(0, held);
    for (let i = 0; i < halves; i++) { yield* h.press('1.loophalf'); yield* h.beats(0, 2); }
    if (!h.engine.decks[0].loop) { yield* h.beats(0, 4); continue; }
    yield* h.pressOnLine('1.loop', 0, 1, 1, -(off * 60) / h.engine.bpm(0)!);
    yield* h.beats(0, 4);
  }
};
/** Answers the call so many beats beside the line, or on another pad. */
const shooter = (off: number, pad = 0): Bot => function* (h, s) {
  for (;;) {
    yield () => s.call !== null;
    const cue = Number(s.call!.slice(-1)) - 1;
    yield* h.pressAt(`1.pad${((cue + pad) % 4) + 1}`, 0, h.line(0, 4, 2.2) + off);
    yield () => s.call === null;
  }
};

const BAD: [string, string, string, Bot][] = [
  ['6.1', 'marks four bars into the phrase', 'off the phrase', function* (h) { for (;;) { const line = h.line(0, 32, 2); yield* h.pressAt('1.pad1', 0, line + 16); yield* h.beats(0, 2); } }],
  ['6.1', 'marks the same place again and again', 'twice', function* (h) { const { engine } = h; for (let i = 1; ; i = (i % 8) + 1) { yield* h.pressAt(`1.pad${i}`, 0, h.line(0, 32, 2)); yield* h.beats(0, 4); engine.beatjump(0, -32); } }],
  ['6.2', 'lets go after two bars', 'too soon', looper(7, 0, 0)],
  ['6.2', 'never halves it', 'not halved', looper(17, 0, 0)],
  ['6.2', 'leaves between two beats', 'off the beat', looper(17, 2, 0.45)],
  ['6.3', 'lets the song run out', 'gap', function* (h) { yield* h.wait_(2000); }],
  ['6.3', 'rushes across', 'too short', function* (h) { for (;;) { yield ready(h); const old = h.s.room, fresh = other(old); yield* h.press(at(old, 'loop')); yield* h.press(at(fresh, 'sync')); yield* h.press(at(fresh, 'play')); yield* h.move('crossfader', 0.5, 0.5); yield* h.beats(fresh, 12); yield* h.move('crossfader', h.side(fresh), 0.5); yield* h.wait_(1); } }],
  ['6.4', 'presses the pad next to it', 'wrong pad', shooter(0, 1)],
  ['6.4', 'comes two beats late', 'late', shooter(1.4)],
  ['6.4', 'cannot wait', 'early', shooter(-1.4)],
  ['6.4', 'does not dare to press', 'late', function* (h) { yield* h.wait_(2000); }],
  ['6.5', 'starts the song on its voice', 'voice too early', function* (h, s) { for (;;) { yield () => !h.engine.decks[1].playing && !s.desk.busy; const { misses } = s; yield* h.press('2.sync'); yield* h.startOn(1, 4, 3); yield* h.move('crossfader', 0.5, 0.3); yield () => s.misses > misses; yield* h.move('crossfader', 0, 0.3); yield* h.wait_(1); } }],
  ['6.5', 'leaves the loop too soon', 'no intro', function* (h) {
    for (;;) {
      yield () => h.engine.decks[1].track !== null && !h.engine.decks[1].playing && !h.s.desk.busy && !h.engine.decks[1].loop;
      if (h.s.desk.padPage[1] === 'hotcues') yield* h.press('2.padpage');
      yield* h.press('2.pad8'); yield* h.press('2.loop'); yield* h.press('2.sync'); yield* h.startOn(1, 4, 3); yield* h.move('crossfader', 0.5, 0.3);
      yield* h.beats(0, 3); yield* h.press('2.loop'); yield* h.beats(0, 12); yield* h.move('crossfader', 1, 0.5); yield* h.wait_(1.5);
    }
  }],
  ['6.5', 'never lets the loop go', 'stuck', function* (h) {
    for (;;) {
      yield () => h.engine.decks[1].track !== null && !h.engine.decks[1].playing && !h.s.desk.busy && !h.engine.decks[1].loop;
      if (h.s.desk.padPage[1] === 'hotcues') yield* h.press('2.padpage');
      yield* h.press('2.pad8'); yield* h.press('2.loop'); yield* h.press('2.sync'); yield* h.startOn(1, 4, 3); yield* h.move('crossfader', 0.5, 0.3);
      yield* h.beats(0, 20); yield* h.move('crossfader', 1, 0.5); yield* h.wait_(1.5);
    }
  }],
];

describe.each<StarLevel>([1, 2, 3])('D2 level 6 at %i stars', (stars) => {
  test.each(LEVELS)('%s: the good bot passes', async (id) => { expectPass(await playDrill(id, stars, undefined, GOOD(stars * 31))); });
  test.each(BAD)('%s: a bot that %s fails with "%s"', async (id, _what, code, bot) => { expectFail(await playDrill(id, stars, bot, wobbly(5)), code); });
});

test('the song without an intro sings where the drill says it does', () => {
  expect(singsIn('dil-on-the-line', 0, 1)).toBe(true);
  expect(singsIn('dil-on-the-line', 32, 64)).toBe(false);
  expect(singsIn('dil-on-the-line', 60, 70)).toBe(false);
  expect(singsIn('dil-on-the-line', 120, 130)).toBe(true);
});
