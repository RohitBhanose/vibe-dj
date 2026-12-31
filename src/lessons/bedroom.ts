import { mod, phraseBeats, wrap } from '@/shared/music';
import { DECKS, other } from '@/shared/types';
import type { Hands, Script } from './hands';
import { beatsText, mixes, offsetGauge } from './mixes';
import { onNew, onOld } from './pair';
import type { Stage } from './stage';
import type { Drill } from './types';

export const toMs = (beats: number, bpm: number): number => (beats * 60000) / bpm;

/** Until the next song lies ready and the last mix is over. */
export const ready = (h: Hands) => (): boolean => {
  const to = other(h.s.room);
  return h.engine.decks[to].track !== null && !h.engine.decks[to].playing && !h.s.desk.busy && !h.s.changing && !h.s.judge.running;
};

/** Sync on, start on a line of the playing song, both together for some beats, then across. */
export function* syncedBlend(h: Hands, beats: number, size = 32): Script {
  const { engine } = h;
  yield ready(h);
  const from = h.s.room;
  const to = other(from);
  h.say('Sync gives the new song the same tempo.');
  yield* h.press(`${to + 1}.sync`);
  h.say(size === 32 ? 'Wait for the next phrase to begin, then press Play.' : 'Count along, and press Play on the one.');
  yield* h.startOn(to, size, 3);
  h.say('Open the crossfader halfway. Now both songs play.');
  yield* h.glide('crossfader', 0.5, from, 1.5);
  const open = engine.beat(from)!;
  yield* h.beat(from, open + beats - 4);
  h.say('Slide the rest of the way. The new song owns the room.');
  yield* h.glide('crossfader', h.side(to), from, 3);
  yield* h.wait_(0.8);
}

const pressPlay: Drill = {
  id: '1.1', level: 1, title: 'Press play', skills: ['flow'],
  why: 'Two decks, one room. Every DJ set is one song playing while the next one gets ready.',
  aim: () => 'Play a song for 8 beats, stop it with Cue, then bring a second song in with the crossfader.',
  steps: [
    { text: 'Press Play on deck 1.', on: ['1.play'] },
    { text: 'Let it run for 8 beats. Count two rounds of four.', on: ['1.overview'] },
    { text: 'Press Cue. The song stops and goes back to its start.', on: ['1.cue'] },
    { text: 'Pick another song in the list, then press Load on deck 2.', on: ['tracks', '2.load'] },
    { text: 'Press Play on deck 2.', on: ['2.play'] },
    { text: 'Slide the crossfader all the way to deck 2.', on: ['crossfader'] },
  ],
  async play(s) {
    const { engine } = s;
    s.aimFor(1, s.by(3, 2, 1));
    // The player tries Play, stops, and takes their time. That says nothing about their flow yet.
    s.mixes = false;
    await s.put(0, 'chai-and-chrome');
    engine.setCrossfader(0.15);
    let since: number | null = null;
    const played = (): number => (since === null ? 0 : ((engine.now() - since) * engine.bpm(0)!) / 60);
    return {
      act({ deck, name }) {
        if (deck !== 0 || s.step > 2) return;
        if (name === 'play') { since = engine.now(); s.at(1); }
        if (name !== 'stop' || since === null) return;
        const beats = played();
        since = null;
        s.at(0);
        if (beats < 7.5) { s.miss('too soon', `That was ${beatsText(beats)}. Let the song run for 8 before you press Cue.`); return; }
        if (Math.abs(engine.position(0) - engine.decks[0].cue) > 0.02) { s.miss('paused', 'That was Pause, so the song stands where it stopped. Play it again, and this time end it with Cue.'); return; }
        s.at(3);
        s.say('Cue brought it back to the start, ready to go again.', 'good');
      },
      load({ deck }) { if (deck === 1 && s.step >= 3) { s.at(4); s.say('Loaded. Deck 2 has its own Play button.', 'good'); } },
      tick() {
        if (s.step === 1 && played() >= 8) { s.at(2); s.say('That was 8 beats. Now Cue.', 'good'); }
        if (s.step === 4 && engine.decks[1].playing) s.at(5);
        if (s.step === 5 && engine.decks[1].playing && engine.level(1) > 0.9 && engine.level(0) < 0.06) s.good('The second song has the room. That was your first change of songs.');
      },
    };
  },
  *demo(h) {
    h.say('Play starts the song.');
    yield* h.press('1.play');
    yield* h.beat(0, 8.6);
    h.say('Cue stops it and goes back to the start.');
    yield* h.press('1.cue');
    h.say('Pick the next song and load it on deck 2.');
    yield* h.load(1, 'front-row-baraat');
    yield* h.press('2.play');
    h.say('The crossfader decides which deck the room hears.');
    yield* h.move('crossfader', 1, 1.2);
    yield* h.wait_(1);
  },
};

const startPoint: Drill = {
  id: '1.2', level: 1, title: 'Set your start point', skills: ['flow'],
  why: 'Cue remembers a place in the song. It is your bookmark, so a song always starts where you want it.',
  aim: (stars) => `Mark a spot with Cue and come back to it, ${stars === 1 ? 'once' : stars === 2 ? 'twice' : 'three times'}.`,
  steps: [
    { text: 'Press Play and find a place you like.', on: ['1.play'] },
    { text: 'Press Play again to pause there.', on: ['1.play'] },
    { text: 'Press Cue. Now this spot is your start point.', on: ['1.cue'] },
    { text: 'Press Play and listen for a moment.', on: ['1.play'] },
    { text: 'Press Cue. The song jumps back to your spot and waits.', on: ['1.cue'] },
  ],
  async play(s) {
    const { engine } = s;
    s.aimFor(s.by(1, 2, 3), s.by(3, 2, 1));
    await s.put(0, 'front-row-baraat');
    engine.setCrossfader(0);
    let mark: number | null = null;
    let old = engine.decks[0].cue;
    let from = 0;
    return {
      act({ deck, name }) {
        if (deck !== 0) return;
        if (name === 'play') { from = engine.now(); s.at(mark === null ? 1 : 4); return; }
        if (name !== 'stop') return;
        const back = Math.abs(engine.position(0) - engine.decks[0].cue) < 0.02;
        if (mark === null) {
          if (back && engine.now() - from > 0.4) { s.at(0); s.miss('not marked', 'Cue pressed while the song plays goes back to the old spot. Pause first with Play, then press Cue to mark a new one.'); } else if (!back) s.at(2);
        } else if (!back) { s.at(3); s.miss('paused', 'That was Pause. Press Play, then use Cue to come back to your spot.'); } else if (engine.now() - from < 0.8) { s.at(3); } else {
          old = mark; mark = null; s.at(0);
          s.good('Back on your spot, to the millisecond.');
        }
      },
      tick() {
        const { cue, playing } = engine.decks[0];
        if (mark === null && !playing && Math.abs(cue - old) > 0.05) { mark = cue; s.at(3); s.say('Marked. Cue will always bring you back here.', 'good'); }
      },
    };
  },
  *demo(h, s) {
    yield* h.rounds(s, function* () {
      h.say('Play, and wait for a good place.');
      yield* h.press('1.play');
      yield* h.wait_(3.1);
      h.say('Pause here.');
      yield* h.press('1.play');
      h.say('Cue marks the spot.');
      yield* h.press('1.cue');
      yield* h.press('1.play');
      yield* h.wait_(2);
      h.say('Cue again, and the song is back on it.');
      yield* h.press('1.cue');
      yield* h.wait_(0.4);
    });
  },
};

const handover: Drill = {
  id: '1.3', level: 1, title: 'The handover', skills: ['flow'], technique: true,
  why: 'A room that goes quiet stops dancing. The next song must be running before the old one leaves.',
  aim: (stars) => `Change the deck the room hears 4 times without a silence. ${['', 'Three slips are', 'Two slips are', 'One slip is'][stars]} fine.`,
  steps: [
    { text: 'Press Play on the deck that is waiting.', on: onNew('play') },
    { text: 'Slide the crossfader all the way to the other deck. Then back, the same way.', on: ['crossfader'] },
  ],
  async play(s) {
    const { engine } = s;
    s.aimFor(4, s.by(3, 2, 1));
    await s.put(0, 'front-row-baraat', { beat: 32, play: true });
    engine.setCrossfader(0);
    await s.put(1, 'glass-garden', { beat: 32, match: true });
    let quiet = false;
    return {
      tick() {
        const next = other(s.room);
        s.at(engine.decks[next].playing ? 1 : 0);
        for (const d of DECKS) if (!engine.decks[d].playing && engine.position(d) > engine.decks[d].track!.duration - 1) engine.seek(d, engine.decks[d].cue);
        if (s.judge.silence() > 0.25 && !quiet) { quiet = true; s.miss('gap', 'The room went silent. Start the waiting deck first, and only then move the crossfader.'); } else if (s.judge.silence() === 0) quiet = false;
      },
      transition(t) { if (t.measures.silence <= 0.25) s.good(['', 'One clean handover. Now back the other way.', 'Two. The music never stopped.', 'Three. One more.', 'Four handovers and not one silence.'][Math.min(4, s.count + 1)]!); },
    };
  },
  *demo(h) {
    for (let i = 0; i < 4; i++) {
      const to = other(h.s.room);
      if (!h.engine.decks[to].playing) { h.say('Start the waiting deck. The room does not hear it yet.'); yield* h.pressAt(`${to + 1}.play`, h.s.room, h.line(h.s.room, 4, 2), 0.012); }
      yield* h.wait_(1);
      h.say('Now slide across.');
      yield* h.move('crossfader', h.side(to), 1);
      yield* h.wait_(1.4);
    }
  },
};

const findTheOne: Drill = {
  id: '2.1', level: 2, title: 'Find the one', skills: ['phrasing'],
  why: 'Indian musicians call it the sam, DJs call it the one: the first beat of the bar, where everything comes together.',
  aim: (stars) => `Tap Space on the one of every bar. 8 hits within ${[0, 140, 90, 60][stars]} ms.`,
  steps: [{ text: 'Listen for four beats: 1, 2, 3, 4. Tap Space only on 1.', on: ['1.counter', 'waves', 'tap'] }],
  hide: (stars) => (stars === 3 ? ['waves', 'counter'] : []),
  async play(s) {
    const { engine } = s;
    const limit = s.by(140, 90, 60);
    s.aimFor(8, s.by(6, 5, 4));
    await s.put(0, s.by('glass-garden', 'chai-and-chrome', 'front-row-baraat'), { beat: 32, play: true });
    engine.setCrossfader(0);
    let last = -99;
    return {
      tap(time) {
        const beat = engine.beat(0, time)!;
        const size = engine.grid(0)!.beatsPerBar;
        const off = wrap(beat, size);
        const late = toMs(off, engine.bpm(0)!);
        const bar = Math.round(beat / size);
        if (Math.abs(off) >= 0.6) { s.miss('wrong beat', `That was beat ${mod(Math.round(beat), size) + 1}. The one is the beat the bar leans on. Count along: 1, 2, 3, 4.`); return; }
        if (Math.abs(late) > limit) { s.miss(late > 0 ? 'late' : 'early', `${Math.round(Math.abs(late))} ms too ${late > 0 ? 'late. Tap with the kick, not after it.' : 'early. Let the beat arrive.'}`); return; }
        if (bar === last) return;
        last = bar;
        s.good(Math.abs(late) < 25 ? 'Right on the sam.' : `On the one, ${Math.round(Math.abs(late))} ms ${late > 0 ? 'late' : 'early'}.`);
      },
    };
  },
  *demo(h, s) {
    h.say('Four beats in a bar. The hand taps Space on the first one, the sam.');
    yield* tapAlong(h, s, 4, 8);
  },
};

function* tapAlong(h: Hands, s: Stage, size: number, times: number): Script {
  h.at = 'tap';
  let beat = h.line(0, size, 2);
  for (let i = 0; i < times; i++, beat += size) {
    yield* h.beat(0, beat);
    s.tap(h.engine.now());
    h.pressed = true;
    yield* h.wait_(0.14);
    h.pressed = false;
  }
}

const feelThePhrase: Drill = {
  id: '2.2', level: 2, title: 'Feel the phrase', skills: ['phrasing'],
  why: 'Songs move in circles of 8 bars. When the circle comes home, something changes. That is where mixes begin.',
  aim: (stars) => `Tap Space when a new phrase begins. 4 hits within ${['', '1 beat', '0.6 of a beat', '0.4 of a beat'][stars]}.`,
  steps: [{ text: 'Count 8 bars, four beats each. Tap Space as the new phrase starts. Something often changes there.', on: ['waves', '1.counter', 'tap'] }],
  hide: (stars) => (stars >= 2 ? ['waves', 'counter'] : []),
  async play(s) {
    const { engine } = s;
    const limit = s.by(1, 0.6, 0.4);
    s.aimFor(4, s.by(4, 3, 2));
    await s.put(0, s.by('front-row-baraat', 'lift-the-lights', 'last-local'), { beat: s.by(16, 8, 8), play: true });
    engine.setCrossfader(0);
    let done = -1;
    return {
      tap(time) {
        const beat = engine.beat(0, time)!;
        const size = phraseBeats(engine.grid(0)!);
        const off = wrap(beat, size);
        const phrase = Math.round(beat / size);
        if (Math.abs(off) <= limit) { if (phrase !== done) { done = phrase; s.good('There. A new phrase, and you felt it come home.'); } return; }
        if (phrase === done && off > 0 && off < 4) return;
        const bars = Math.abs(off) / 4;
        s.miss(off > 0 ? 'late' : 'early', bars < 1 ? `${Math.abs(off).toFixed(1)} beats too ${off > 0 ? 'late' : 'early'}. You were close.` : `A phrase line is ${bars.toFixed(0)} ${bars < 1.5 ? 'bar' : 'bars'} ${off > 0 ? 'behind you' : 'ahead'}. Eight bars make one circle.`);
      },
    };
  },
  *demo(h, s) {
    h.say('Eight bars make a phrase. Count them, and tap as the next one begins.');
    yield* tapAlong(h, s, 32, 4);
  },
};

const startOnTheOne: Drill = {
  id: '2.3', level: 2, title: 'Start on the one', skills: ['phrasing', 'beatmatch'], technique: true,
  why: 'If both songs start their bar together, they already sound like one. Half of every mix is this press.',
  aim: (stars) => `Start deck 2 exactly on a bar of deck 1. 4 good starts within ${[0, 90, 60, 35][stars]} ms.`,
  steps: [
    { text: 'Rest on Play of deck 2 and count deck 1: 1, 2, 3, 4. Press on the next 1.', on: ['2.play', '1.counter'] },
    { text: 'Listen to how they sit together. Deck 2 goes back by itself.', on: ['waves'] },
  ],
  async play(s) {
    const { engine } = s;
    const limit = s.by(90, 60, 35);
    s.aimFor(4, s.by(5, 4, 3));
    await s.put(0, 'front-row-baraat', { beat: 32, play: true });
    await s.put(1, 'glass-garden', { beat: 32, match: true });
    engine.setCrossfader(0.5);
    s.gauge = offsetGauge(s, limit, () => 1);
    let checking = false;
    return {
      act({ deck, name }) {
        if (deck === 0 && name === 'stop') { s.after(0.3, () => engine.play(0)); return; }
        if (deck !== 1 || name !== 'play' || checking) return;
        checking = true;
        s.at(1);
        s.after(0.15, () => {
          // Two songs far apart in tempo run together in double or half time, and then their beats count differently.
          const per = 2 ** Math.round(Math.log2(engine.bpm(1)! / engine.bpm(0)!));
          const off = wrap(engine.beat(1)! / per - engine.beat(0)!, 4);
          const gap = toMs(off, engine.bpm(0)!);
          const size = Math.round(Math.abs(gap));
          if (Math.abs(gap) <= limit) s.good(size < 15 ? 'Dead on. Two songs, one drum.' : `Good start, ${size} ms ${gap > 0 ? 'early' : 'late'}.`);
          else if (Math.abs(off) > 0.5) s.miss('wrong beat', `The beats meet, but this was beat ${mod(Math.round(-off), 4) + 1}, not the one. Count the bar again.`);
          else s.miss(gap > 0 ? 'early' : 'late', `${size} ms too ${gap > 0 ? 'early. Wait for the kick to land.' : 'late. Start your finger a little sooner.'}`);
        });
        s.after(s.by(4.2, 3.4, 3.4), () => { engine.pause(1); engine.seek(1, engine.decks[1].cue); checking = false; s.at(0); });
      },
    };
  },
  *demo(h) {
    for (let i = 0; i < 4; i++) {
      yield () => !h.engine.decks[1].playing;
      h.say('One, two, three, four, and Play lands on the one.');
      yield* h.startOn(1, 4, 5);
      yield* h.wait_(0.6);
      h.say('Both kicks fall together.');
      yield* h.wait_(1.5);
    }
  },
};

const meetSync: Drill = {
  id: '3.1', level: 3, title: 'Meet Sync', skills: ['phrasing', 'flow'], technique: true,
  why: 'Sync matches tempo and beat for you. You still choose the moment, and that is the musical part.',
  aim: (stars) => `Sync, start on the one, let both play for 16 beats, then move across${stars === 1 ? '' : ', twice'}.`,
  steps: [
    { text: 'Press Sync on the waiting deck. Its BPM becomes the same.', on: onNew('sync') },
    { text: 'Press its Play button on the one of the playing song.', on: onNew('play') },
    { text: 'Open the crossfader halfway and hear 16 beats of both.', on: ['crossfader'] },
    { text: 'Slide the rest of the way.', on: ['crossfader'] },
  ],
  play: (s) => mixes(s, {
    songs: ['front-row-baraat', 'lift-the-lights', 'glass-garden', 'last-local'], goal: s.by(1, 2, 2), allowed: s.by(3, 2, 1),
    tick() {
      const next = s.engine.decks[other(s.room)];
      s.at(!next.sync ? 0 : !next.playing ? 1 : s.judge.running && s.judge.running.overlapBeats >= 16 ? 3 : 2);
    },
    check(t) {
      if (!t.sync) return { code: 'no sync', text: 'Sync was off, so the two tempos pulled apart. Press Sync on the new deck before you start it.' };
      const bar = Math.abs(wrap(t.measures.phraseBeats ?? 0, 4));
      if (bar > 0.5) return { code: 'not on the one', text: `The beats were together, but the new song started on beat ${mod(Math.round(-wrap(t.measures.phraseBeats!, 4)), 4) + 1}. Press Play on the one.` };
      if (t.measures.overlapBeats < 15.5) return { code: 'too short', text: `Both songs played together for ${beatsText(t.measures.overlapBeats)}. Give them 16, so you can hear them lock.` };
      return null;
    },
    good: (t) => `${beatsText(t.measures.overlapBeats)} of two songs as one. That is a blend.`,
  }),
  *demo(h, s) { yield* h.rounds(s, () => syncedBlend(h, 21, 32)); },
};

const slowHands: Drill = {
  id: '3.2', level: 3, title: 'Slow hands', skills: ['flow', 'phrasing'], technique: true,
  why: 'Beginners rush the crossfader. Give both songs time together and nobody notices where one ended.',
  aim: () => 'Two blends in which both songs play together for 16 to 40 beats.',
  steps: [
    { text: 'Sync the waiting deck and start it on the one.', on: onNew('sync', 'play') },
    { text: 'Open the crossfader and count four bars or more.', on: ['crossfader'] },
    { text: 'Now let the old song go.', on: ['crossfader'] },
  ],
  play: (s) => mixes(s, {
    songs: ['monsoon-letters', 'corner-shop-gold', 'chai-and-chrome', 'night-bus-home'], goal: 2, allowed: s.by(3, 2, 1),
    tick() { const r = s.judge.running; s.at(!r ? 0 : r.overlapBeats < 16 ? 1 : 2); },
    check(t) {
      const beats = t.measures.overlapBeats;
      if (beats < 15.5) return { code: 'too short', text: `That blend lasted ${beatsText(beats)}. Slower: at least 16, which is four bars.` };
      if (beats > 40.5) return { code: 'too long', text: `That blend lasted ${beatsText(beats)}. After 40 the room no longer knows which song it is dancing to.` };
      return null;
    },
    good: (t) => `${beatsText(t.measures.overlapBeats)} together. Smooth.`,
  }),
  *demo(h, s) { yield* h.rounds(s, () => syncedBlend(h, 28)); },
};

const threeInARow: Drill = {
  id: '3.3', level: 3, title: 'Three in a row', skills: ['phrasing', 'flow'], technique: true,
  why: 'Start a new song where a phrase begins, and its big moments land together with the old one.',
  aim: (stars) => `Three blends of 12 to 48 beats, each starting within ${['', '2 beats', '1 beat', 'half a beat'][stars]} of a phrase line.`,
  steps: [
    { text: 'Sync, then wait for the phrase lamps to start again.', on: (s) => [...onNew('sync')(s), ...onOld('counter')(s)] },
    { text: 'Press Play on the first beat of the phrase.', on: onNew('play') },
    { text: 'Blend across.', on: ['crossfader'] },
  ],
  play: (s) => mixes(s, {
    songs: ['glass-garden', 'last-local', 'lift-the-lights', 'front-row-baraat', 'lezim-lane'], goal: 3, allowed: s.by(3, 2, 1),
    tick() { const next = s.engine.decks[other(s.room)]; s.at(!next.sync ? 0 : !next.playing ? 1 : 2); },
    check(t) {
      const { overlapBeats: beats, phraseBeats: off } = t.measures;
      const limit = s.by(2, 1, 0.5);
      if (off !== null && Math.abs(off) > limit + 0.05) return { code: 'off the phrase', text: `The new song came in ${beatsText(Math.abs(off))} ${off > 0 ? 'before' : 'after'} the phrase line. Press Play when the eight lamps start again.` };
      if (beats < 11.5) return { code: 'too short', text: `Only ${beatsText(beats)} together. Give a blend at least 12.` };
      if (beats > 48.5) return { code: 'too long', text: `${beatsText(beats)} is a long time for two songs. Let the old one go before 48.` };
      return null;
    },
    good: () => 'On the phrase. Both songs turned the corner together.',
  }),
  *demo(h, s) { yield* h.rounds(s, () => syncedBlend(h, 22)); },
};

export const BEDROOM: Drill[] = [pressPlay, startPoint, handover, findTheOne, feelThePhrase, startOnTheOne, meetSync, slowHands, threeInARow];
