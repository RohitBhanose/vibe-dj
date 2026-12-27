import { wrap } from '@/shared/music';
import { JUDGE } from '@/shared/tuning';
import type { Hands } from './hands';
import { DROP } from './pair';
import type { Stage } from './stage';
import { Strokes, type Stroke } from './strokes';
import type { Drill, Play } from './types';
import { voiceEntry } from './voice';

/** Level 9, "Scratch". Deck 1 keeps the beat, deck 2 is the record under his hand. */

const VOICE_AT = 1;
/** A fast beat is hard to scratch to with a mouse, so the app picks a calm one for deck 1. */
const CALM = 105;
/** Where the mid knob of a song without stems stands, so that the voice on the record stays in front. */
const THIN = 0.25;

interface Ear {
  /** The record changed direction. `beat` is on the clock of deck 1, `open` tells whether the fader let it through. */
  turn?(beat: number, open: boolean): void;
  stroke?(stroke: Stroke, beats: number): void;
  tick?(beat: number, hand: boolean): void;
}

async function record(s: Stage, ear: Ear): Promise<Play> {
  const { engine, desk } = s;
  const { curve } = engine;
  s.atEnd(() => { engine.setCurve(curve); });
  // The record starts one beat into the voice, where there is sound to both sides of the needle.
  await s.putVoice(1, 'dil-on-the-line', (voice) => { const entry = voiceEntry(voice); return entry === null ? null : entry + 1; }, VOICE_AT);
  await s.put(0, 'chai-and-chrome', { beat: DROP, play: true });
  if (engine.decks[0].hasStems) { engine.setStem(0, 'vocal', false); engine.setStem(0, 'melody', false); } else {
    engine.setKnob(0, 'mid', THIN);
    if (!s.line) s.say('Deck 1 has no stems, so its mid knob is down to leave room for the voice.');
  }
  engine.onlyStem(1, 'vocal');
  engine.setVinyl(1, true);
  // The scratch curve leaves both decks at full level in the middle.
  engine.setCurve('scratch');
  engine.setCrossfader(0.5);
  desk.activeDeck = 1;
  const home = engine.position(1);
  const strokes = new Strokes();
  let idle = engine.now();
  const open = (): boolean => engine.level(1) > JUDGE.audibleLevel;
  strokes.onTurn = (time) => ear.turn?.(engine.beat(0, time)!, open());
  strokes.onStroke = (stroke) => ear.stroke?.(stroke, ((stroke.to - stroke.from) * engine.bpm(0)!) / 60);
  return {
    act({ deck, name }) { if (deck === 0 && name === 'stop') s.after(0.4, () => engine.play(0)); },
    scratch({ deck, velocity, time }) { if (deck !== 1) return; strokes.fader(open()); strokes.feed(velocity, time); },
    tick() {
      const now = engine.now();
      const hand = engine.decks[1].mode === 'scratch';
      strokes.fader(open());
      if (hand) idle = now; else if (strokes.current) strokes.release();
      // Between two tries the needle goes back to where the voice begins.
      if (!hand && !engine.decks[1].playing && now - idle > 0.8 && Math.abs(engine.position(1) - home) > 0.02) engine.seek(1, home);
      s.at(hand ? 1 : 0);
      ear.tick?.(engine.beat(0)!, hand);
    },
  };
}

const HAND = { text: 'Vinyl is on. Press the middle of the right record and hold it.', on: ['2.jog'] };
/** Moves the record to and fro, turning around so many times a beat. */
export const wiggle = (h: Hands, perBeat: number, speed: number): number => {
  const at = h.engine.beat(0)! * perBeat;
  return (Math.floor(at) % 2 === 0 ? 1 : -1) * speed;
};

const baby: Drill = {
  id: '9.1', level: 9, title: 'Baby scratch', skills: ['beatmatch'], technique: true,
  why: 'Push, pull, push, pull, in time. Every other scratch grows from it. A mouse is a poor turntable, so take it slowly.',
  aim: (stars) => `Turn the record around on every half beat. 24 turns, each within ${[0, 0.16, 0.11, 0.07][stars]} of a beat.`,
  steps: [HAND, { text: 'Small moves, to and fro. Turn on the beat, and once more halfway to the next.', on: ['2.jog'] }],
  play(s) {
    const limit = s.by(0.16, 0.11, 0.07);
    // Turning anywhere at all would still hit the wide window two times out of three, so the slips are few.
    s.aimFor(24, s.by(9, 9, 7));
    let before = -9;
    let told = false;
    return record(s, {
      turn(beat) {
        const gap = beat - before;
        before = beat;
        const off = wrap(beat * 2, 1) / 2;
        // A turn after a rest only starts the run.
        if (Math.abs(gap) > 0.75) { if (!told && gap > 0.75 && gap < 1.5) { told = true; s.say('Twice as fast: one turn on the beat, one in between.'); } return; }
        if (Math.abs(off) > limit) s.miss('off the half', `A turn came ${Math.abs(off).toFixed(2)} of a beat too ${off > 0 ? 'late' : 'early'}. Let the drums lead your hand.`);
        else s.good(s.count + 1 >= 24 ? '24 turns in time. That is a scratch.' : s.count % 8 === 7 ? 'In the pocket. Keep it rolling.' : 'In time.');
      },
    });
  },
  *demo(h, s) {
    h.say('To and fro, and the turns fall on the beat and in between.');
    yield* h.reach('2.jog');
    let slot = NaN, late = 0, half = false;
    yield* h.scratch(1, () => {
      if (s.result) return null;
      if (s.count >= 12 && !half) { half = true; h.say('Small moves. The drums lead, and the hand follows.'); }
      const at = h.engine.beat(0)! * 2;
      if (Math.floor(at) !== slot) { slot = Math.floor(at); late = Math.abs(h.manner.error()) * (h.engine.bpm(0)! / 30); }
      return ((at - slot < late ? slot - 1 : slot) % 2 === 0 ? 1 : -1) * 0.9;
    });
  },
};

const scribble: Drill = {
  id: '9.2', level: 9, title: 'Scribble', skills: ['beatmatch'], technique: true,
  why: 'Tense your arm until it trembles, and let the record tremble with it. Short, fast, and very loud.',
  aim: (stars) => `Turn the record around at least ${[0, 3, 4, 6][stars]} times a beat, for 4 beats without a break.${stars === 1 ? '' : ' Twice.'}`,
  steps: [HAND, { text: 'Tiny moves, as fast as you can, for 4 beats. Then let go and rest.', on: ['2.jog'] }],
  play(s) {
    const need = s.by(3, 4, 6);
    s.aimFor(s.by(1, 2, 2), s.by(6, 5, 4));
    let run: number[] = [];
    let done = false;
    const finish = (): void => {
      const [first, last] = [run[0], run[run.length - 1]];
      const [count, over] = [run.length, done];
      run = []; done = false;
      if (over || first === undefined || last === undefined || count < 4) return;
      const beats = last - first;
      const rate = (count - 1) / Math.max(0.25, beats);
      if (rate >= need * 0.95) s.miss('too short', `Fast enough, but only for ${beats.toFixed(1)} beats. Hold on for 4.`);
      else s.miss('too slow', `${rate.toFixed(1)} turns a beat, and it takes ${need}. Make the moves smaller, not harder.`);
    };
    return record(s, {
      turn(beat) {
        if (run.length > 0 && (beat < run[run.length - 1]! || beat - run[run.length - 1]! > 1)) finish();
        run.push(beat);
        if (done) return;
        const recent = run.filter((b) => b > beat - 4);
        const each = [0, 1, 2, 3].every((i) => recent.filter((b) => b > beat - 4 + i && b <= beat - 3 + i).length >= need - 1);
        if (beat - run[0]! >= 3.9 && recent.length >= need * 4 - 1 && each) { done = true; s.good(`${(recent.length / 4).toFixed(1)} turns a beat, for a whole bar. Shake out your arm.`); }
      },
      tick(beat, hand) { const last = run[run.length - 1]; if (last !== undefined && (beat - last > 1 || beat < last || (!hand && beat - last > 0.5))) finish(); },
    });
  },
  *demo(h, s) {
    yield* h.rounds(s, function* () {
      h.say('Small and fast, for one bar.');
      const until = h.engine.now() + (5.5 * 60) / h.engine.bpm(0)!;
      yield* h.scratch(1, () => (h.engine.now() > until ? null : wiggle(h, s.by(4, 5, 7), 0.8)));
      h.say('And rest.');
      yield* h.beats(0, 3);
    });
  },
};

const tear: Drill = {
  id: '9.3', level: 9, title: 'Tear', skills: ['beatmatch'], technique: true, optional: true,
  why: 'Pull the record back in two pieces instead of one, and one sound becomes two.',
  aim: () => 'Push forward in one go, then pull back with a short stop in the middle. 8 of those pulls.',
  steps: [HAND, { text: 'Push. Then pull, stop, pull. Like tearing a strip of paper in two goes.', on: ['2.jog'] }],
  play(s) {
    s.aimFor(8, s.by(12, 8, 5));
    return record(s, {
      stroke(stroke) {
        if (stroke.way > 0 || stroke.length < 0.05) return;
        if (stroke.stops > 0) s.good(s.count + 1 >= 8 ? 'Eight tears. The mouse did not deserve you.' : 'Torn in two.');
        else s.miss('no stop', 'That pull came in one piece. Stop for a moment halfway back, then finish it.');
      },
    });
  },
  *demo(h, s) {
    h.say('Push. Pull, stop, pull.');
    yield* h.scratch(1, () => {
      if (s.result) return null;
      const at = ((h.engine.beat(0)! % 2) + 2) % 2;
      return at < 0.9 ? 1 : at < 1.3 ? -1 : at < 1.55 ? 0 : -1;
    });
  },
};

const chirp: Drill = {
  id: '9.4', level: 9, title: 'Chirp', skills: ['beatmatch'], technique: true, optional: true,
  why: 'Close the fader just as the record turns, and the scratch chirps like a bird.',
  aim: () => 'Hide 8 turns behind the fader, and let the sound through in between.',
  steps: [HAND, { text: 'Hold N to shut the fader as the record turns. Let go of N while it runs.', on: ['2.jog', 'crossfader'] }],
  play(s) {
    s.aimFor(8, s.by(12, 8, 5));
    let opened = false;
    return record(s, {
      turn(_beat, open) {
        const was = opened;
        opened = false;
        if (open) s.miss('heard', 'The turn was heard. Shut the fader with N a moment before the record changes direction.');
        else if (!was) s.miss('never open', 'The fader stayed shut the whole way, so nobody heard anything. Open it while the record runs.');
        else s.good(s.count + 1 >= 8 ? 'Eight chirps. Open a window.' : 'Chirp.');
      },
      tick() { if (s.engine.level(1) > JUDGE.audibleLevel && s.engine.decks[1].mode === 'scratch') opened = true; },
    });
  },
  *demo(h, s) {
    h.say('The other hand holds N at every turn.');
    let shut = false;
    yield* h.scratch(1, () => {
      const near = Math.abs(wrap(h.engine.beat(0)! * 2, 1)) / 2 < 0.13;
      if (near !== shut) { shut = near; h.hold2('crossfader_cut', 1, near); }
      if (s.result) { h.hold2('crossfader_cut', 1, false); return null; }
      return wiggle(h, 2, 1);
    });
  },
};

const transform: Drill = {
  id: '9.5', level: 9, title: 'Transform', skills: ['beatmatch'], technique: true, optional: true,
  why: 'One long, slow pull, chopped into pieces with the fader. It is the sound of a robot changing its mind.',
  aim: () => 'Move the record slowly in one direction for a beat or more, and shut the fader at least 3 times on the way. 6 of those.',
  steps: [HAND, { text: 'One slow, even move. Tap N three times or more while it lasts. Hold N on the way back.', on: ['2.jog', 'crossfader'] }],
  play(s) {
    s.aimFor(6, s.by(12, 8, 5));
    return record(s, {
      stroke(stroke, beats) {
        if (!stroke.heard || stroke.length < 0.05) return;
        if (beats < 0.9) s.miss('too short', `That move lasted ${beats.toFixed(1)} beats. Go slower, for a whole beat or more, and hold N on the way back.`);
        else if (stroke.cuts < 3) s.miss('not chopped', `${stroke.cuts === 0 ? 'The fader never moved' : stroke.cuts === 1 ? 'Only one chop' : 'Only two chops'}. Tap N at least three times while the record runs.`);
        else s.good(s.count + 1 >= 6 ? 'Six. The robot has decided.' : `${stroke.cuts} chops in one move.`);
      },
    });
  },
  *demo(h, s) {
    h.say('One long move, and N, N, N, N.');
    let shut = true;
    h.hold2('crossfader_cut', 1, true);
    yield* h.scratch(1, () => {
      const at = ((h.engine.beat(0)! % 3) + 3) % 3;
      // Two beats forward in pieces, one beat back in silence.
      const close = at >= 1.95 || at < 0.03 || (at * 4) % 2 >= 1.2;
      if (close !== shut) { shut = close; h.hold2('crossfader_cut', 1, close); }
      if (s.result) { h.hold2('crossfader_cut', 1, false); return null; }
      return at < 2 ? 0.6 : -1.2;
    });
  },
};

export const SCRATCH: Drill[] = [baby, scribble, tear, chirp, transform]
  .map((d) => ({ ...d, calm: CALM, practice: { all: false, stems: [1], why: 'Deck 2 plays a practice song because none of your own has stems yet. Press Make stems for this list in Free play.' } }));
