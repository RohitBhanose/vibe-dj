import type { Engine } from '@/audio/engine';
import { trimKnob } from '@/shared/curves';
import { matchRate } from '@/shared/music';
import { AUDIO } from '@/shared/tuning';
import { other, type DeckId } from '@/shared/types';
import { ready } from './bedroom';
import type { Hands, Script } from './hands';
import { offsetGauge } from './mixes';
import { at, DROP, either, misplace, pitchAt, together } from './pair';
import type { Drill } from './types';

/** Level 5, "Ears only". Sync is put away, so the player's ears do what it did. */

const NO_SYNC = ['sync'] as const;

const twoRooms: Drill = {
  id: '5.1', level: 5, title: 'Two rooms', skills: ['beatmatch'],
  why: 'Your left ear hears the room, your right ear hears the next song. This is what headphones are for.',
  aim: (stars) => `Switch to Split, listen to deck 2 with PFL, and line it up within ${[0, 40, 25, 15][stars]} ms for 8 beats, while the crowd hears nothing of it.${stars === 1 ? '' : ' Twice.'}`,
  steps: [
    { text: 'Press Speakers under the faders until it says Split. Now each ear has a job.', on: ['output'] },
    { text: 'Press PFL on deck 2. It means "listen before the fader": only your right ear gets it.', on: ['2.pfl'] },
    { text: 'Start deck 2 on the one of deck 1. The crossfader stays where it is.', on: ['2.play'] },
    { text: 'Push or hold back deck 2 with its jog wheel until both kicks are one, and keep them there.', on: ['2.jog', '2.nudge-', '2.nudge+'] },
  ],
  hide: (stars) => [...NO_SYNC, ...(stars === 3 ? ['waves' as const] : [])],
  async play(s) {
    const { engine, desk } = s;
    const limit = s.by(40, 25, 15);
    const before = desk.settings.output;
    s.atEnd(() => desk.setOutput(before));
    desk.setOutput('speakers');
    s.aimFor(s.by(1, 2, 2), s.by(4, 3, 2));
    await s.put(0, 'front-row-baraat', { beat: 32, play: true });
    await s.put(1, 'glass-garden', { match: true });
    engine.setCrossfader(0);
    s.gauge = offsetGauge(s, limit, () => 1);
    let since: number | null = null;
    let busy = false;
    const previewing = (): boolean => engine.output !== 'speakers' && engine.decks[1].pfl;
    /** Deck 2 back at its start, ready for another try. */
    const again = (): void => { busy = true; since = null; s.after(0.3, () => { engine.stop(1); engine.setCrossfader(0); busy = false; }); };
    return {
      act({ deck, name }) {
        if (deck === 0 && name === 'stop') { s.after(0.3, () => engine.play(0)); return; }
        if (deck !== 1 || name !== 'play' || busy) return;
        if (!previewing()) { s.miss('no preview', engine.output === 'speakers' ? 'You started it blind. In Speakers mode nobody hears deck 2, not even you. Switch to Split first.' : 'You started it blind. Press PFL on deck 2, so your right ear hears it.'); again(); }
      },
      tick() {
        if (busy) return;
        const { playing } = engine.decks[1];
        s.at(playing ? 3 : engine.output === 'speakers' ? 0 : !engine.decks[1].pfl ? 1 : 2);
        if (!playing) { since = null; return; }
        if (engine.level(1) > 0.06) { s.miss('heard', 'The crowd heard you searching for the beat. Keep the crossfader on deck 1 until both kicks are one.'); again(); return; }
        if (Math.abs(engine.beatOffsetMs(1)!) > limit || !previewing()) { since = null; return; }
        since ??= engine.now();
        if (((engine.now() - since) * engine.bpm(0)!) / 60 < 8) return;
        s.good('Eight beats as one, and the crowd heard nothing. Now you could bring it in whenever you like.');
        if (s.result) return;
        busy = true;
        s.after(1.2, () => { void s.put(1, 'last-local', { match: true }).then(() => { busy = false; since = null; }, () => s.fail('song', 'The next song could not be loaded. Try the drill again.')); });
      },
    };
  },
  *demo(h, s) {
    yield* h.rounds(s, function* () {
      yield () => h.engine.decks[1].track !== null && !h.engine.decks[1].playing && !h.s.desk.busy;
      if (h.engine.output === 'speakers') { h.say('Split puts the room in your left ear, and the next song in your right.'); yield* h.press('output'); yield* h.wait_(0.8); }
      if (!h.engine.decks[1].pfl) { h.say('PFL sends deck 2 to your right ear.'); yield* h.press('2.pfl'); yield* h.wait_(0.5); }
      h.say('Start on the one. This press comes a little late, as real ones do.');
      yield* h.pressAt('2.play', 0, h.line(0, 4, 4), AUDIO.startLead - 0.07);
      yield* h.beats(0, 5);
      h.say('Hear the double kick? Push the wheel forward, a little at a time, until it is one.');
      yield* h.tighten(1, 6, 5);
    });
  },
};

const fasterSlower: Drill = {
  id: '5.2', level: 5, title: 'Faster or slower?', skills: ['tempo'],
  why: 'Before you can match two tempos, your ear has to tell which one runs away.',
  aim: (stars) => `Two songs start together, ${['', '5%', '3%', '1.5%'][stars]} apart in tempo. Say whether deck 2 is faster or slower. Six right answers, with two wrong ones at most.`,
  steps: [{ text: 'The first kicks fall together. A few bars on, which deck gets there first?', on: ['choice-1', 'choice-2'] }],
  hide: (stars) => [...NO_SYNC, 'bpm', 'pitch', 'range', ...(stars >= 2 ? ['waves' as const, 'counter' as const] : [])],
  async play(s) {
    const { engine } = s;
    const apart = s.by(0.05, 0.03, 0.015);
    s.aimFor(6, 2);
    await s.put(0, 'glass-garden');
    await s.put(1, 'lift-the-lights', { match: true });
    engine.setCrossfader(0.5);
    engine.setPitchRange(1, Math.max(16, engine.decks[1].pitchRange));
    const same = engine.rate(1);
    const signs = s.shuffle([1, 1, 1, 1, -1, -1, -1, -1]);
    let round = 0;
    const next = (): void => {
      together(s, DROP + 32 * Math.floor(s.random() * 3));
      engine.setPitch(1, (same * (1 + apart * signs[round]!) - 1) * 100);
      s.choices = ['Deck 2 is faster', 'Deck 2 is slower'];
      s.changed();
    };
    next();
    return {
      choose(index) {
        const faster = signs[round]! > 0;
        const right = (index === 0) === faster;
        round++;
        s.choices = [];
        const truth = faster ? 'Its kicks come earlier and earlier.' : 'Its kicks fall further and further behind.';
        if (right) s.good(`Yes, deck 2 is ${faster ? 'faster' : 'slower'}. ${truth}`);
        else s.miss('wrong answer', `Deck 2 is ${faster ? 'faster' : 'slower'}. ${truth} Hold on to the kick of deck 1 and listen for the other one around it.`);
        if (!s.result) s.after(2.6, next);
      },
    };
  },
  *demo(h, s) {
    while (!s.result) {
      yield () => s.choices.length > 0;
      h.say('Both start together. Hold on to deck 1, and listen where the kick of deck 2 goes.');
      yield* h.wait_(3.4);
      const faster = matchRate(h.engine.bpm(1)!, h.engine.bpm(0)!) < 1;
      h.say(faster ? 'It arrives before the beat: faster.' : 'It drags behind the beat: slower.');
      yield* h.reach(faster ? 'choice-1' : 'choice-2');
      s.choose(faster ? 0 : 1);
      yield* h.wait_(0.5);
    }
  },
};

const nudgeHome: Drill = {
  id: '5.3', level: 5, title: 'Nudge it home', skills: ['beatmatch'],
  why: 'Same tempo, but the kicks fall one after the other. A push of the record brings them together.',
  aim: (stars) => `Deck 2 runs beside the beat. Bring it within ${[0, 25, 15, 10][stars]} ms and hold it for 8 beats. Three rounds, up to ${['', 'a minute', '45 seconds', '45 seconds'][stars]} each.`,
  steps: [
    { text: 'Push the jog wheel of deck 2 forward or back. If the gap grows, go the other way.', on: ['2.jog', '2.nudge-', '2.nudge+'] },
    { text: 'One kick. Hands off, and let it run for 8 beats.', on: ['2.jog'] },
  ],
  hide: (stars) => [...NO_SYNC, ...(stars === 3 ? ['waves' as const] : [])],
  async play(s) {
    const { engine } = s;
    const limit = s.by(25, 15, 10);
    const time = s.by(60, 45, 45);
    s.aimFor(3, s.by(4, 3, 2));
    await s.put(0, 'glass-garden');
    await s.put(1, 'last-local', { match: true });
    engine.setCrossfader(0.5);
    s.gauge = offsetGauge(s, limit, () => 1);
    let begun = 0, off = 0;
    let since: number | null = null;
    let busy = true;
    const round = (): void => {
      off = either(s, 60, 140);
      together(s);
      misplace(s, 1, off);
      since = null; busy = false; begun = engine.now();
      s.at(0);
    };
    const later = (): void => { busy = true; if (!s.result) s.after(1.8, round); };
    round();
    return {
      act({ deck, name }) { if (name === 'stop' && !busy) s.after(0.1, () => { if (!busy) engine.play(deck); }); },
      tick() {
        if (busy) return;
        const now = engine.now();
        const x = engine.beatOffsetMs(1);
        if (x === null) return;
        if (Math.abs(x) <= limit) {
          since ??= now;
          s.at(1);
          if (((now - since) * engine.bpm(0)!) / 60 >= 8) { s.good(`One kick, ${Math.round(Math.abs(x))} ms apart.${s.count < 2 ? ' Here comes the next one.' : ''}`); later(); }
          return;
        }
        since = null;
        s.at(0);
        // Far beyond where it started, on the same side: the player is pushing away from the beat.
        if (Math.sign(x) === Math.sign(off) && Math.abs(x) > Math.abs(off) + 45) { s.miss('wrong way', `Deck 2 was ${off > 0 ? 'ahead' : 'behind'}, and that push took it further away. Turn the wheel ${off > 0 ? 'back' : 'forward'} when it is ${off > 0 ? 'ahead' : 'behind'}.`); later(); } else if (now - begun > time) { s.miss('time', `Out of time, still ${Math.round(Math.abs(x))} ms ${x > 0 ? 'ahead' : 'behind'}. Small pushes, then listen for two beats.`); later(); }
      },
    };
  },
  *demo(h, s) {
    while (!s.result) {
      const round = s.count;
      yield* h.wait_(1.6);
      h.say(h.engine.beatOffsetMs(1)! > 0 ? 'Deck 2 comes first, so hold it back.' : 'Deck 2 comes second, so push it forward.');
      yield* h.keep(1, 5, () => s.count > round || s.result !== null);
      h.say('Together. That is what it should sound like.');
      yield* h.wait_(2);
    }
  },
};

const matchTempo: Drill = {
  id: '5.4', level: 5, title: 'Match the tempo', skills: ['tempo'],
  why: 'Two songs only stay together when they run equally fast. The tempo slider is your Sync now.',
  aim: (stars) => `Deck 2 is 2 to 5% off. Bring it within ${['', '0.4%', '0.2%', '0.1%'][stars]} with its tempo slider and leave it there for 4 seconds. Three rounds.`,
  steps: [
    { text: 'Which one runs ahead? Move the tempo slider of deck 2. Down is faster.', on: ['2.pitch'] },
    { text: 'Nearly there. When the kicks stop drifting apart, let go.', on: ['2.pitch'] },
  ],
  hide: (stars) => [...NO_SYNC, ...(stars >= 2 ? ['bpm' as const] : []), ...(stars === 3 ? ['waves' as const] : [])],
  async play(s) {
    const { engine } = s;
    const limit = s.by(0.4, 0.2, 0.1);
    const [patience, time] = [s.by(12, 14, 18), s.by(75, 75, 90)];
    s.aimFor(3, s.by(4, 3, 3));
    await s.put(0, 'glass-garden');
    await s.put(1, 'lift-the-lights', { match: true });
    engine.setCrossfader(0.5);
    const same = engine.rate(1);
    const gap = (): number => ahead(engine) * 100;
    s.gauge = { label: 'Difference in tempo', unit: '% apart', within: limit, range: 5, digits: 2, ends: ['Deck 2 slower', 'Deck 2 faster'], read: () => (busy ? null : gap()) };
    let begun = 0, last = 0, since = 0;
    let busy = true, moved = false;
    const round = (): void => {
      together(s);
      engine.setPitch(1, (same * (1 + either(s, 2, 5) / 100) - 1) * 100);
      last = engine.decks[1].pitch;
      begun = since = engine.now(); busy = false; moved = false;
      s.at(0);
    };
    const later = (): void => { busy = true; if (!s.result) s.after(2, round); };
    round();
    return {
      act({ deck, name }) { if (name === 'stop' && !busy) s.after(0.1, () => { if (!busy) engine.play(deck); }); },
      tick() {
        if (busy) return;
        const now = engine.now();
        const { pitch } = engine.decks[1];
        if (pitch !== last) { last = pitch; since = now; moved = true; }
        const x = gap();
        s.at(Math.abs(x) < 1 ? 1 : 0);
        if (moved && Math.abs(x) <= limit) {
          if (now - since >= 4) { s.good(`${Math.abs(x).toFixed(2)}% apart. They could run together for minutes.`); later(); }
          return;
        }
        if (moved && now - since > patience) { moved = false; s.miss('off', `Deck 2 is still ${Math.abs(x).toFixed(1)}% too ${x > 0 ? 'fast' : 'slow'}. Listen for four bars: if its kick creeps ${x > 0 ? 'ahead' : 'behind'}, move a little more.`); } else if (now - begun > time) { s.miss('time', `Out of time, and ${Math.abs(x).toFixed(1)}% too ${x > 0 ? 'fast' : 'slow'}. Big move first, then half of it back, then small ones.`); later(); }
      },
    };
  },
  *demo(h, s) {
    while (!s.result) {
      const round = s.count;
      yield* h.wait_(2);
      const { engine } = h;
      const gap = ahead(engine);
      const goal = (engine.rate(1) / (1 + gap) - 1) * 100;
      h.say(gap > 0 ? 'Deck 2 runs away. Slider up, slower.' : 'Deck 2 falls behind. Slider down, faster.');
      yield* h.move('2.pitch', pitchAt(h, 1, goal - Math.sign(gap) * 0.7), 1.4);
      yield* h.wait_(1.4);
      h.say('A little too far. Come back by half.');
      yield* h.move('2.pitch', pitchAt(h, 1, goal), 0.8);
      h.say('The kicks keep their distance now. That is the same tempo.');
      yield () => s.count > round || s.result !== null;
      yield* h.wait_(2.2);
    }
  },
};

const holdIt: Drill = {
  id: '5.5', level: 5, title: 'Hold it', skills: ['beatmatch', 'tempo'],
  why: 'By ear you are never exactly right, so songs drift. Lean in early, and nobody else will hear it.',
  aim: (stars) => `Keep both songs within ${[0, 30, 20, 12][stars]} ms for ${[0, 32, 64, 64][stars]} beats. Their tempos are not quite the same, so they will drift.`,
  steps: [{ text: 'Listen for the kick getting wider. Then lean on the jog wheel of deck 2, just a little.', on: ['2.jog', '2.nudge-', '2.nudge+', '2.pitch'] }],
  hide: (stars) => [...NO_SYNC, 'bpm', ...(stars === 3 ? ['waves' as const] : [])],
  async play(s) {
    const { engine } = s;
    const limit = s.by(30, 20, 12);
    s.aimFor(s.by(4, 8, 8), s.by(4, 3, 2));
    await s.put(0, 'glass-garden');
    await s.put(1, 'last-local', { match: true });
    engine.setCrossfader(0.5);
    s.gauge = offsetGauge(s, limit, () => 1);
    const same = engine.rate(1);
    let since = 0;
    let outside: number | null = null;
    let busy = true;
    const round = (): void => {
      together(s);
      engine.setPitch(1, (same * (1 + either(s, 0.2, 0.35) / 100) - 1) * 100);
      misplace(s, 1, 0);
      since = engine.now(); outside = null; busy = false;
    };
    round();
    return {
      act({ deck, name }) { if (name === 'stop' && !busy) s.after(0.1, () => { if (!busy) engine.play(deck); }); },
      tick() {
        if (busy) return;
        const now = engine.now();
        const x = engine.beatOffsetMs(1);
        if (x === null) return;
        if (Math.abs(x) > limit) {
          outside ??= now;
          // A blink outside, in the middle of a push, is no reason to stop.
          if (now - outside < 0.4) return;
          const held = Math.floor(((now - since) * engine.bpm(0)!) / 60);
          s.count = 0;
          s.miss(x > 0 ? 'ran ahead' : 'fell behind', `After ${held} beats deck 2 ${x > 0 ? 'ran ahead' : 'fell behind'}. Correct as soon as the kick sounds wider, not when it sounds double.`);
          busy = true;
          if (!s.result) s.after(1.8, round);
          return;
        }
        outside = null;
        const done = Math.floor(((now - since) * engine.bpm(0)!) / 60 / 8);
        if (done <= s.count) return;
        s.count = done;
        if (done >= s.goal) s.pass(`${s.goal * 8} beats, held together by your ear.`); else s.changed();
      },
    };
  },
  *demo(h, s) {
    h.say('It drifts a few milliseconds every second. Small pushes keep it home.');
    yield* h.keep(1, 5, () => s.result !== null);
  },
};

/** How much faster deck 2 runs than deck 1, as a share. Half and double the tempo keep the same beat. */
const ahead = (engine: Engine): number => 1 / matchRate(engine.bpm(1)!, engine.bpm(0)!) - 1;

/** The tempo of the other deck, set with the slider as the player would. */
export function* setTempo(h: Hands, deck: DeckId, seconds = 0.8): Script {
  const rate = matchRate(h.engine.grid(deck)!.bpm, h.engine.bpm(other(deck))!);
  yield* h.move(at(deck, 'pitch'), pitchAt(h, deck, (rate - 1) * 100), seconds);
}

/** A blend without Sync: tempo, start, and the last milliseconds before the room hears anything. */
export function* handBlend(h: Hands, beats: number, { size = 32, tempo = true, tight = 8 } = {}): Script {
  const { engine } = h;
  yield ready(h);
  const from = h.s.room, to = other(from);
  yield* h.move(at(to, 'gain'), trimKnob(engine.loudness(from) - engine.decks[to].track!.analysis!.loudness), 0.6);
  yield* h.move(at(to, 'low'), 0, 0.3);
  if (tempo) yield* setTempo(h, to);
  yield* h.startOn(to, size, 3);
  if (tight > 0) yield* h.tighten(to, tight, 1.5);
  yield* h.glide('crossfader', 0.5, from, 2);
  const start = engine.beat(from)!;
  yield* h.reach(at(from, 'low'));
  yield* h.beat(from, Math.ceil((start + beats / 2) / 4) * 4, 0.3 + h.manner.reach);
  yield* h.move(at(from, 'low'), 0, 0.2);
  yield* h.move(at(to, 'low'), 0.5, 0.1);
  yield* h.beat(from, start + beats);
  yield* h.glide('crossfader', h.side(to), from, 3);
  yield* h.wait_(0.8);
}

export const EARS: Drill[] = [twoRooms, fasterSlower, nudgeHome, matchTempo, holdIt];
