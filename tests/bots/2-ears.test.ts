import { describe, test } from 'vitest';
import { at, pitchAt } from '@/lessons/pair';
import type { StarLevel } from '@/shared/types';
import { expectFail, expectPass, GOOD, playDrill, wobbly, type Bot } from './rig';

const LEVELS = ['5.1', '5.2', '5.3', '5.4', '5.5'];
const idle: Bot = function* (h) { yield* h.wait_(2000); };

const BAD: [string, string, string, Bot][] = [
  ['5.1', 'plays without listening first', 'no preview', function* (h) { for (;;) { yield () => !h.engine.decks[1].playing; yield* h.press('2.play'); yield* h.wait_(1.5); } }],
  ['5.1', 'turns on PFL but stays in Speakers', 'no preview', function* (h) { yield* h.press('2.pfl'); for (;;) { yield () => !h.engine.decks[1].playing; yield* h.press('2.play'); yield* h.wait_(1.5); } }],
  ['5.1', 'searches for the beat in front of the crowd', 'heard', function* (h) { yield* h.press('output'); yield* h.press('2.pfl'); for (;;) { yield () => !h.engine.decks[1].playing; yield* h.press('2.play'); yield* h.wait_(0.3); yield* h.move('crossfader', 0.5, 0.5); yield* h.wait_(1.5); } }],
  ['5.2', 'always says faster', 'wrong answer', function* (_h, s) { for (;;) { yield () => s.choices.length > 0; s.choose(0); } }],
  ['5.2', 'hears it the wrong way round', 'wrong answer', function* (h, s) { for (;;) { yield () => s.choices.length > 0; s.choose(h.engine.bpm(1)! > h.engine.bpm(0)! ? 1 : 0); } }],
  ['5.3', 'pushes the wrong way', 'wrong way', function* (h) { for (;;) { const x = h.engine.beatOffsetMs(1)!; h.s.controls.get('2.jog').turn(Math.sign(x) * 2); yield* h.wait_(0.1); } }],
  ['5.3', 'does nothing', 'time', idle],
  ['5.4', 'stops one percent away', 'off', function* (h, s) { for (;;) { const gap = h.engine.bpm(1)! / h.engine.bpm(0)! - 1; yield* h.move('2.pitch', pitchAt(h, 1, (h.engine.rate(1) / (1 + gap) - 1) * 100 + 1), 0.5); const { misses } = s; yield () => s.misses > misses; yield* h.wait_(0.5); } }],
  ['5.4', 'does nothing', 'time', idle],
];

describe.each<StarLevel>([1, 2, 3])('D2 level 5 at %i stars', (stars) => {
  test.each(LEVELS)('%s: the good bot passes', async (id) => { expectPass(await playDrill(id, stars, undefined, GOOD(stars * 31))); });
  test.each(BAD)('%s: a bot that %s fails with "%s"', async (id, _what, code, bot) => { expectFail(await playDrill(id, stars, bot, wobbly(5)), code); });
  test('5.5: a bot that lets it drift fails with the side it drifted to', async () => {
    const run = await playDrill('5.5', stars, idle);
    expectFail(run, run.stage.engine.beatOffsetMs(1)! > 0 ? 'ran ahead' : 'fell behind');
  });
  test('5.5: a bot that corrects far too late fails', async () => {
    const run = await playDrill('5.5', stars, function* (h) { for (;;) { const x = h.engine.beatOffsetMs(1)!; if (Math.abs(x) > 45) h.s.controls.get(at(1, 'jog')).turn(-Math.sign(x) * 8); yield* h.wait_(0.5); } });
    expectFail(run, run.result!.code === 'ran ahead' ? 'ran ahead' : 'fell behind');
  });
});
