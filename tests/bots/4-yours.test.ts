import { describe, expect, test } from 'vitest';
import { MOVES, padPage } from '@/lessons/moves';
import { pressKey, writePad } from '@/lessons/yours';
import type { StarLevel } from '@/shared/types';
import { expectFail, expectPass, GOOD, playDrill, type Bot } from './rig';

const ECHO = "loop 4 & effect_active 'echo' on";
const pad = (script: string, off = 0): Bot => function* (h) {
  yield* writePad(h, 0, 0, 'Mine', script);
  for (;;) { yield* h.pressOnLine('1.pad1', 0, 4, 3, (-off * 60) / 120); yield* h.wait_(4); }
};
const rebind: Bot = function* (h, s) { yield* h.press('keys-open'); s.desk.learn('deck 2 sync'); s.desk.takeKey({ code: 'KeyH', altKey: true, ctrlKey: false, shiftKey: false }); };

const BAD: [string, string, string, Bot][] = [
  ['11.1', 'forgets the loop', 'no loop', pad("effect_active 'echo' on")],
  ['11.1', 'forgets the echo', 'no echo', pad('loop 4')],
  ['11.1', 'loops two bars', 'wrong length', pad("loop 8 & effect_active 'echo' on")],
  ['11.1', 'presses beside the one', 'off the one', pad(ECHO, 1.5)],
  ['11.2', 'still reaches for the mouse', 'not your key', function* (h, s) { yield* rebind(h, s); for (;;) { yield () => s.call !== null; yield* h.press('2.sync'); yield () => s.call === null; } }],
  ['11.2', 'does not hear it', 'too slow', function* (h, s) { yield* rebind(h, s); yield* h.wait_(2000); }],
  ['11.2', 'presses the old key', 'too slow', function* (h, s) { yield* rebind(h, s); for (;;) { yield () => s.call !== null; s.desk.keyScript('Alt+KeyU'); yield () => s.call === null; } }],
  ['11.3', 'writes pads and then mixes with the mouse', 'too few', function* (h) {
    for (const [i, script] of ['loop 8', 'loop 16', 'echo_out'].entries()) yield* writePad(h, 1, i, '', script);
    for (;;) yield* MOVES['bass swap'](h, 16);
  }],
];

describe.each([1, 2, 3] as StarLevel[])('D2 level 11 at %i stars', (stars) => {
  test.each(['11.1', '11.2', '11.3'])('%s: a good bot passes', async (id) => { expectPass(await playDrill(id, stars, undefined, GOOD(stars), { limit: 1200 })); });
  test.each(BAD)('%s: a bot that %s fails: %s', async (id, _what, code, bot) => { expectFail(await playDrill(id, stars, bot, undefined, { limit: 1800 }), code); });
});
test.each([2, 3] as StarLevel[])('11.3 at %i stars: three own pads in a careless mix are not enough', async (stars) => {
  expectFail(await playDrill('11.3', stars, function* (h, s) {
    for (const [i, script] of ['eq_high 50%', 'gain 85%', 'eq_low 60%'].entries()) yield* writePad(h, 1, i, '', script);
    for (;;) {
      yield () => !s.changing && !s.desk.busy && s.engine.decks[s.room === 0 ? 1 : 0].track !== null && !s.judge.running;
      const to = s.room === 0 ? 1 : 0;
      yield* padPage(h, to, 'custom');
      for (const n of [1, 2, 3]) yield* h.press(`${to + 1}.pad${n}`);
      yield* h.press(`${to + 1}.play`);
      yield* h.move('crossfader', 0.5, 0.3);
      yield* h.wait_(8);
      yield* h.move('crossfader', h.side(to), 0.3);
      yield* h.wait_(1.5);
    }
  }, undefined, { limit: 1200 }), 'low score');
});
test('C5 a key he moved works at once, the old one is free, and the demo puts both back', async () => {
  const { stage, result } = await playDrill('11.2', 1, undefined, undefined, { showing: true });
  expect(result?.passed).toBe(true); expect(stage.desk.settings.keys).toEqual({}); expect(stage.desk.keyScript('Alt+KeyU')).toBe('deck 2 sync');
  let own = '', old: string | undefined = '';
  await playDrill('11.2', 1, function* (h, s) { yield* rebind(h, s); own = s.desk.keyScript('Alt+KeyH')!; old = s.desk.keyScript('Alt+KeyU'); yield* pressKey(h, 'Alt+KeyH'); }, undefined, { limit: 5 });
  expect(own).toBe('deck 2 sync'); expect(old).toBeUndefined();
});
