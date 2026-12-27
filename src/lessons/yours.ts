import { ownKeyFor } from '@/script/keys';
import { wrap } from '@/shared/music';
import { other, type DeckId } from '@/shared/types';
import { ready } from './bedroom';
import type { Hands, Script } from './hands';
import { mixes } from './mixes';
import { closeSide, padPage } from './moves';
import { at, DROP, joinIn } from './pair';
import type { Stage } from './stage';
import type { Drill } from './types';

/** Level 11, "Make it yours". Pads and keys that do what he thinks of. */

const EXAMPLE = "loop 4 & effect_active 'echo' on";

/** Pads and keys as he left them, once the demo is over. */
function putBack(s: Stage): void {
  if (!s.showing) return;
  const { customPads, keys } = s.desk.settings;
  s.atEnd(() => s.desk.change({ customPads, keys }));
}

/** A command of his own: a custom pad, or a key he chose himself. */
export function isOwn(s: { desk: Stage['desk'] }, source: string, script: string): boolean {
  const { desk } = s;
  const [kind, name] = source.split(' ');
  if (kind === 'pad') return desk.padPage[Number(name) as DeckId] === 'custom';
  return kind === 'key' && Object.entries(desk.settings.keys).some(([combo, command]) => command === script && combo.split('+').pop() === name);
}

/** How many commands he has written or moved. */
export const ownCount = (s: { desk: Stage['desk'] }): number => {
  const { customPads, keys } = s.desk.settings;
  return new Set([...customPads.map((p) => p.script), ...Object.values(keys)].filter((x) => x && x !== 'nothing')).size;
};

/** Write a custom pad, letter by letter. */
export function* writePad(h: Hands, deck: DeckId, index: number, label: string, script: string): Script {
  const { desk } = h.s;
  yield* padPage(h, deck, 'custom');
  yield* h.reach(at(deck, `pad${index + 1}`));
  desk.editPad(index);
  yield* h.reach('pad-label');
  desk.write({ label });
  yield* h.reach('pad-script');
  for (let i = 1; i <= script.length; i++) { desk.write({ script: script.slice(0, i) }); yield* h.wait_(h.manner.reach / 12); }
  yield* h.press('pad-save');
}

/** Press a key of the keyboard, with whatever command is on it. */
export function* pressKey(h: Hands, combo: string): Script {
  const { desk } = h.s;
  const script = desk.keyScript(combo);
  if (!script) throw new Error(`No command on ${combo}`);
  const source = `key ${combo.split('+').pop()!}`;
  desk.hold(source, script, desk.activeDeck, true);
  yield* h.wait_(0.1);
  desk.letGo(source);
}

const firstScript: Drill = {
  id: '11.1', level: 11, title: 'Your first script', skills: ['phrasing'],
  why: 'Two buttons need two hands. A pad with a command of your own needs one finger.',
  aim: (stars) => `Write a pad that loops 4 beats and turns on echo. Press it on the one, within ${['', '1 beat', '0.6 of a beat', '0.35 of a beat'][stars]}. ${['', 'Once', 'Twice', 'Three times'][stars]}.`,
  steps: [
    { text: 'Turn the pads of deck 1 to the Custom page and click a pad.', on: ['1.padpage', '1.page-custom', '1.pad1'] },
    { text: `Write: ${EXAMPLE}. The & means "and also". Then press Save.`, on: ['pad-script', 'pad-save'] },
    { text: 'Press your pad on the one of the next bar.', on: (s) => { const i = s.desk.settings.customPads.findIndex((p) => p.script.includes('loop')); return [`1.pad${i < 0 ? 1 : i + 1}`]; } },
  ],
  hide: (stars) => (stars === 3 ? ['waves', 'counter'] : []),
  async play(s) {
    const { engine, desk } = s;
    const limit = s.by(1, 0.6, 0.35);
    s.aimFor(s.by(1, 2, 3), s.by(4, 3, 2));
    putBack(s);
    await s.put(0, 'front-row-baraat', { beat: DROP, play: true });
    engine.setCrossfader(0);
    let resting = false;
    let clean = true;
    const rest = (): void => { resting = true; s.after(3, () => { engine.loopOff(0); engine.setEffect(0, { on: false }); resting = false; }); };
    return {
      act({ deck, name }) { if (deck === 0 && name === 'stop') s.after(0.4, () => engine.play(0)); },
      use(source, script) {
        if (resting || !isOwn(s, source, script)) return;
        const { loop, effect } = engine.decks[0];
        const beat = engine.beat(0)!;
        const echo = effect.on && effect.name === 'echo';
        const was = clean;
        rest();
        if (!was) { s.say('The loop or the echo was already on, so that press cannot be counted. Let both go first.', 'warn'); return; }
        if (!loop) { s.miss('no loop', echo ? 'The echo came on, but nothing is looping. Add this in front: loop 4 &' : 'Nothing is looping. The command starts with: loop 4'); return; }
        if (!echo) { s.miss('no echo', `The loop holds, but it stays dry. Add this at the end: & effect_active 'echo' on`); return; }
        if (Math.abs(loop.beats - 4) > 0.01) { s.miss('wrong length', `Your loop is ${loop.beats} beats long. This one should be 4, one whole bar.`); return; }
        const off = wrap(beat, 4);
        if (Math.abs(off) > limit) { s.miss('off the one', `The pad works. You pressed it ${Math.abs(off).toFixed(1)} beats ${off > 0 ? 'after' : 'before'} the one. Count to four and press on the next one.`); return; }
        s.good(['', 'One finger, two moves. That pad is yours, and it stays on the Custom page.', 'Twice, right on the one.', 'Three times. You could do it with your eyes shut.'][Math.min(3, s.count + 1)]!);
      },
      tick() {
        const { loop, effect } = engine.decks[0];
        clean = loop === null && !effect.on;
        const mine = desk.settings.customPads.some((p) => p.script);
        s.at(desk.panel === 'pad' ? 1 : mine && desk.padPage[0] === 'custom' ? 2 : 0);
      },
    };
  },
  *demo(h, s) {
    h.say('The last pad page belongs to you.');
    yield* writePad(h, 0, 0, 'Loop + echo', EXAMPLE);
    yield* h.rounds(s, function* () {
      h.say('On the one.');
      yield* h.pressOnLine('1.pad1', 0, 4, 3);
      h.say('Four beats, going round in their own echo.');
      yield* h.wait_(3.4);
    });
  },
};

const SYNC = 'deck 2 sync';

const moveAKey: Drill = {
  id: '11.2', level: 11, title: 'Move a key', skills: ['beatmatch'],
  why: 'A key you find without looking beats any mouse. Put it where your finger already is.',
  aim: (stars) => `Give Sync of deck 2 a new key. Then deck 2 slips away ${['', 'three', 'four', 'six'][stars]} times. Catch it with that key within ${[0, 8, 5, 3][stars]} seconds.`,
  steps: [
    { text: 'Press Keys at the top. Click the Sync key of deck 2, then press the one you want, such as Alt+H.', on: (s) => (s.desk.panel === 'keys' ? [`key ${SYNC}`] : ['keys-open']) },
    { text: 'Listen. When the two songs fall apart, press your key.', on: ['2.sync'] },
  ],
  async play(s) {
    const { engine, desk } = s;
    const limit = s.by(8, 5, 3);
    s.aimFor(s.by(3, 4, 6), s.by(3, 2, 2));
    putBack(s);
    s.atEnd(() => desk.closePanel());
    await s.put(0, 'glass-garden', { beat: DROP, play: true });
    await s.put(1, 'last-local', { beat: DROP, match: true });
    engine.setCrossfader(0.5);
    engine.setSync(1, true);
    joinIn(s, 1);
    let slipped: number | null = null;
    let planned = false;
    let caught = false;
    const slip = (): void => {
      planned = false;
      engine.setSync(1, false);
      engine.setPitch(1, engine.decks[1].pitch + (s.random() < 0.5 ? -4 : 4));
      slipped = engine.now();
      caught = false;
      s.call = 'Deck 2 slipped away';
      s.changed();
    };
    const home = (): void => { slipped = null; s.call = null; if (!engine.decks[1].sync) engine.setSync(1, true); s.changed(); };
    return {
      act({ deck, name }) { if (name === 'stop') s.after(0.3, () => { engine.play(deck); if (deck === 1) engine.setSync(1, true); }); },
      use(source, script) { if (script === SYNC && slipped !== null && isOwn(s, source, script)) caught = true; },
      tick() {
        const key = ownKeyFor(desk.settings.keys, SYNC);
        s.at(key ? 1 : 0);
        if (slipped === null) {
          if (key && !planned) { planned = true; s.after(3 + s.random() * 3, slip); }
          return;
        }
        const seconds = engine.now() - slipped;
        if (engine.decks[1].sync) {
          const mine = caught;
          home();
          if (mine) s.good(`Caught after ${seconds.toFixed(1)} seconds.${s.count + 1 >= s.goal ? ' The key stays yours. The key list can always put the old one back.' : ''}`);
          else s.miss('not your key', 'You caught it, but not with your new key. Leave the mouse alone for this one.');
        } else if (seconds > limit) { home(); s.miss('too slow', `Deck 2 ran free for ${limit} seconds. Rest your finger on the key while you listen.`); }
      },
    };
  },
  *demo(h, s) {
    const { desk } = s;
    h.say('Keys shows every command and the key it sits on.');
    yield* h.press('keys-open');
    yield* h.reach(`key ${SYNC}`);
    desk.learn(SYNC);
    h.say('Click it, then press the key you want. Alt and H, right under the hand.');
    yield* h.wait_(1.2);
    desk.takeKey({ code: 'KeyH', altKey: true, ctrlKey: false, shiftKey: false });
    yield* h.press('keys-open');
    yield* h.reach('2.sync');
    while (!s.result) {
      yield () => s.call !== null || s.result !== null;
      if (s.result) return;
      yield* h.wait_(0.8);
      h.say('There it goes. One key, and it is home.');
      yield* pressKey(h, 'Alt+KeyH');
      yield () => s.call === null || s.result !== null;
    }
  },
};

/** The three pads the demo writes. Together they are a whole mix. */
const TRIO: [string, string][] = [
  ['Get ready', 'sync on & eq_low 0%'],
  ['Swap bass', 'deck other eq_low 0% & eq_low 50%'],
  ['Echo away', 'deck other echo_out'],
];

const threeOfYours: Drill = {
  id: '11.3', level: 11, title: 'Three of your own', skills: ['flow', 'bass'],
  why: 'Your best mix is a few moves you always make. Give each of them a pad, and you are free to listen.',
  aim: (stars) => `Mix to the next song with three different pads or keys of your own on the way.${['', '', ' Twice, each worth 60 points or more.', ' Twice, each worth 75 points or more.'][stars]}`,
  steps: [
    { text: 'Fill three pads of the Custom page with commands you would use in a mix. Keys you moved count too.', on: ['1.padpage', '2.padpage', '1.page-custom', '2.page-custom', 'keys-open'] },
    { text: 'Start the next song and bring it in. Use three of your own on the way.', on: (s) => { const d = other(s.room) + 1; return [`${d}.play`, 'crossfader', ...[1, 2, 3].map((n) => `${d}.pad${n}`)]; } },
  ],
  async play(s) {
    const { desk } = s;
    const points = s.by(0, 60, 75);
    putBack(s);
    const used = new Set<string>();
    const plan = await mixes(s, {
      songs: ['front-row-baraat', 'glass-garden', 'lift-the-lights', 'last-local'], goal: s.by(1, 2, 2), allowed: s.by(4, 3, 2),
      check(t) {
        const count = used.size;
        used.clear();
        if (count < 3) return { code: 'too few', text: count === 0 ? 'A mix, but none of it came from your own pads or keys. Use three of them on the way.' : `You used ${count === 1 ? 'one' : 'two'} of your own. This mix wants three different ones.` };
        if (t.score < points) return { code: 'low score', text: `Three of your own, but the mix came to ${Math.round(t.score)} points and ${points} are needed. ${t.scores.beatmatch !== null && t.scores.beatmatch < 60 ? 'Put sync on into one of your pads.' : 'Start on the phrase, with one bassline at a time.'}` };
        return null;
      },
      good: (t) => `Three moves of your own, ${Math.round(t.score)} points. Nobody else mixes like that.`,
    });
    return {
      ...plan,
      use(source, script) { if (script !== 'nothing' && isOwn(s, source, script)) used.add(script); },
      tick() { plan.tick?.(); if (!s.changing) s.at(ownCount({ desk }) >= 3 ? 1 : 0); },
    };
  },
  *demo(h, s) {
    h.say('Three pads, for three moves of one mix.');
    for (const [i, [label, script]] of TRIO.entries()) yield* writePad(h, 1, i, label, script);
    while (!s.result) {
      yield ready(h);
      const from = s.room, to = other(from);
      yield* padPage(h, to, 'custom');
      yield* closeSide(h, from);
      h.say('One: tempo and bass of the new song.');
      yield* h.press(at(to, 'pad1'));
      yield* h.startOn(to, 32, 3);
      yield* h.glide('crossfader', 0.5, from, 2);
      h.say('Two: the basslines trade places, on the line.');
      yield* h.pressOnLine(at(to, 'pad2'), from, 8, 5);
      yield* h.beats(from, 5);
      h.say('Three: the old song leaves in its own echo.');
      yield* h.pressOnLine(at(to, 'pad3'), to, 4, 1);
      yield* h.move('crossfader', h.side(to), 1.5);
      yield* h.wait_(3);
    }
  },
};

export const YOURS: Drill[] = [firstScript, moveAKey, threeOfYours];
