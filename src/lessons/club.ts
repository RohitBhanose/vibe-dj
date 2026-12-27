import { TECHNIQUE_NAMES } from '@/judge/coach';
import type { Transition } from '@/judge/judge';
import { trimKnob } from '@/shared/curves';
import { wrap } from '@/shared/music';
import { other, type DeckId } from '@/shared/types';
import { ready } from './bedroom';
import { beatsText, mixes, type Fault } from './mixes';
import { backspin, echoOut, MOVES, type Move } from './moves';
import { at, DROP, onNew, onOld, pitchAt } from './pair';
import type { Stage } from './stage';
import type { Drill } from './types';

/** Level 7, "Transitions". */

const middle = (s: Stage): boolean => s.engine.crossfader > 0.25 && s.engine.crossfader < 0.75;
const ofBeat = (limit: number): string => (limit === 1 ? '1 beat' : limit === 0.5 ? 'half a beat' : limit === 0.25 ? 'a quarter of a beat' : `${limit} of a beat`);
const wrongMove = (t: Transition, wanted: Move): Fault => ({ code: 'wrong move', text: `That was ${TECHNIQUE_NAMES[t.technique].toLowerCase() === 'echo out' ? 'an' : 'a'} ${TECHNIQUE_NAMES[t.technique].toLowerCase()}. ${HOW[wanted]}` });

/** One sentence for each way out, said when it was asked for and something else came. */
const HOW: Record<Move, string> = {
  'bass swap': 'For a bass swap, bring the new song in with its Low down, then trade the two Low knobs on the one.',
  cut: 'For a cut, both songs run in step and the crossfader jumps across in one push.',
  'echo out': 'For an echo out, press Echo Out on the old song as the new one starts.',
  'filter fade': 'For a filter fade, both play while you close the filter of the old song over two bars or more, then slide across.',
  'loop out': 'For a loop out, loop the old song, 8 beats or fewer, and let it turn at least twice before you slide across.',
  backspin: 'For a backspin, press Backspin on the old song two beats before the new one starts.',
};

const echo: Drill = {
  id: '7.1', level: 7, title: 'Echo out', skills: ['flow', 'phrasing'], technique: true,
  why: 'An echo lets the old song fall away into space. Whatever comes next lands in the clear.',
  aim: (stars) => `Send the old song off with Echo Out and start the new one on the one, within ${ofBeat([1, 1, 0.6, 0.35][stars]!)}. Twice.`,
  steps: [
    { text: 'Put the crossfader in the middle. The new song stays silent until you press Play.', on: ['crossfader'] },
    { text: 'Count the bar. On the one, press Echo Out on the old song and Play on the new one.', on: (s) => [...onOld('echoout')(s), ...onNew('play')(s)] },
  ],
  async play(s) {
    const limit = s.by(1, 0.6, 0.35);
    let echoed = false;
    const play = await mixes(s, {
      songs: ['lift-the-lights', 'front-row-baraat', 'glass-garden', 'last-local'], goal: 2, allowed: s.by(4, 3, 2),
      handed: () => { echoed = false; },
      tick() { s.at(middle(s) ? 1 : 0); },
      check(t) {
        if (!echoed) return { ...wrongMove(t, 'echo out'), code: 'no echo' };
        const { phraseBeats, overlapBeats } = t.measures;
        if (overlapBeats > 4) return { code: 'too long', text: `Both songs ran together for ${beatsText(overlapBeats)} first. The echo is the goodbye, so let it go as the new one starts.` };
        if (phraseBeats === null || t.technique !== 'echo out') return { code: 'too late', text: 'The echo had died before the new song came. Press both on the same beat.' };
        const off = wrap(phraseBeats, 4);
        return Math.abs(off) > limit ? { code: 'off the one', text: `The new song came ${Math.abs(off).toFixed(1)} beats ${off < 0 ? 'after' : 'before'} the one. The echo gives you room, but the floor still counts to four.` } : null;
      },
      good: () => 'Gone into space, and the new song on solid ground.',
    });
    s.gauge = null;
    return { ...play, act({ deck, name }) { if (name === 'echo out' && deck === s.room) echoed = true; } };
  },
  *demo(h, s) { yield* h.rounds(s, () => echoOut(h)); },
};

const cutOnDrop: Drill = {
  id: '7.2', level: 7, title: 'Cut on the drop', skills: ['phrasing', 'flow'], technique: true,
  why: 'No blend, no goodbye. On the drop it is suddenly another song, and the room screams.',
  aim: (stars) => `The new song waits 8 bars before its drop. Run it unheard and cut to it on the drop, within ${ofBeat([1, 1, 0.5, 0.25][stars]!)}. Three times.`,
  steps: [
    { text: 'Sync the new song and start it as a phrase begins. Leave the crossfader where it is.', on: onNew('sync', 'play') },
    { text: 'Eight lamps, eight bars. When they are full, push the crossfader across in one go. A click on its far end does it.', on: ['crossfader', '1.counter', '2.counter'] },
  ],
  hide: (stars) => (stars === 3 ? ['waves'] : []),
  async play(s) {
    const { engine, judge } = s;
    const limit = s.by(1, 0.5, 0.25);
    let landed = { of: -1, beat: 0 };
    const play = await mixes(s, {
      songs: ['glass-garden', 'last-local', 'lift-the-lights', 'front-row-baraat'], goal: 3, allowed: s.by(4, 3, 2),
      next: () => ({ beat: DROP - 32 }),
      tick() {
        const r = judge.running;
        if (r && landed.of !== r.start) landed = { of: r.start, beat: engine.beat(r.to, r.start)! };
        s.at(engine.decks[other(s.room)].playing ? 1 : 0);
      },
      check(t) {
        const { overlapBeats, phraseBeats } = t.measures;
        if (overlapBeats > 1.05) return { code: 'too slow', text: `Both songs were heard for ${overlapBeats.toFixed(1)} beats. A cut has no in-between. Go across in one push.` };
        const off = landed.beat + overlapBeats / 2 - DROP;
        if (Math.abs(off) > limit) return { code: off < 0 ? 'early' : 'late', text: `The cut came ${Math.abs(off) > 1.5 ? beatsText(Math.abs(off)) : `${Math.abs(off).toFixed(1)} of a beat`} ${off < 0 ? 'before' : 'after'} the drop. Count the last bar aloud and push on the next one.` };
        if (phraseBeats !== null && Math.abs(wrap(phraseBeats, 4)) > 0.6) return { code: 'off the bar', text: 'The drop fell into the middle of the old bar, so the count tripped. Start the new song on the one.' };
        return null;
      },
      good: () => ['Bang. On the drop.', 'Again, right on it.', 'Three drops, three screams.'][Math.min(2, s.count)]!,
    });
    s.gauge = {
      label: 'Beats to the drop', unit: 'beats', within: limit, range: 16, digits: 0, ends: ['The drop is past', 'The drop is coming'],
      read: () => { const next = other(s.room); return engine.decks[next].playing && engine.beat(next)! < DROP + 16 ? DROP - engine.beat(next)! : null; },
    };
    return play;
  },
  *demo(h, s) {
    yield* h.rounds(s, function* () {
      yield ready(h);
      const from = s.room, to = other(from);
      h.say('Sync first. The crossfader stays where it is.');
      yield* h.press(at(to, 'sync'));
      h.say('Start it as the phrase begins. Only your right ear knows.');
      yield* h.startOn(to, 32, 3);
      h.say('Eight bars until the drop.');
      yield* h.reach('crossfader');
      yield* h.beat(to, DROP - 4);
      h.say('Last bar. One, two, three, four.');
      yield* h.beat(to, DROP, 0.05);
      yield* h.move('crossfader', h.side(to), 0.08);
      yield* h.wait_(1.2);
    });
  },
};

const spinBack: Drill = {
  id: '7.3', level: 7, title: 'Backspin', skills: ['phrasing', 'flow'], technique: true,
  why: 'The oldest trick there is: throw the record backwards and let the next song answer.',
  aim: (stars) => `Spin the old song back and land the new one on the one, within ${ofBeat([1, 1, 0.6, 0.35][stars]!)}. Twice.`,
  steps: [
    { text: 'Put the crossfader in the middle.', on: ['crossfader'] },
    { text: 'One, two, then Backspin on beat 3.', on: onOld('backspin') },
    { text: 'The spin lasts two beats. On the one, press Play on the new song.', on: onNew('play') },
  ],
  async play(s) {
    const { engine } = s;
    const limit = s.by(1, 0.6, 0.35);
    let spin: { deck: DeckId; time: number; beat: number; bpm: number } | null = null;
    const play = await mixes(s, {
      songs: ['front-row-baraat', 'last-local', 'lift-the-lights', 'glass-garden'], goal: 2, allowed: s.by(4, 3, 2),
      handed: () => { spin = null; },
      tick() { s.at(spin ? 2 : middle(s) ? 1 : 0); },
      check(t) {
        if (t.technique !== 'backspin' || !spin) return { ...wrongMove(t, 'backspin'), code: 'no backspin' };
        // Where the old song would have been if nobody had touched it.
        const off = t.start < spin.time ? -wrap(t.measures.phraseBeats ?? 0, 4) : wrap(spin.beat + ((t.start - spin.time) * spin.bpm) / 60, 4);
        return Math.abs(off) > limit ? { code: 'off the one', text: `The new song came ${Math.abs(off).toFixed(1)} beats ${off > 0 ? 'after' : 'before'} the one. Keep counting while the record spins: three, four, one.` } : null;
      },
      good: () => 'Back it went, and the answer came on the one.',
    });
    s.gauge = null;
    return { ...play, act({ deck, name, time }) { if (name === 'backspin' && deck === s.room) spin = { deck, time, beat: engine.beat(deck, time)!, bpm: engine.bpm(deck)! }; } };
  },
  *demo(h, s) { yield* h.rounds(s, () => backspin(h)); },
};

const bigJump: Drill = {
  id: '7.4', level: 7, title: 'The big jump', skills: ['flow'], technique: true,
  far: ['chai-and-chrome', 'lift-the-lights'],
  why: 'When two tempos are far apart, as 92 and 124 BPM are, do not blend. End one song, then begin the next.',
  aim: () => 'Jump from the slow song to the fast one. No blend, and no silence longer than 4 beats. Twice.',
  steps: [
    { text: 'Put the crossfader in the middle. Leave Sync off: the new song keeps its own tempo.', on: ['crossfader'] },
    { text: 'End the slow song with Echo Out, Brake or Backspin, and press Play on the fast one right after.', on: (s) => [...onOld('echoout', 'brake', 'backspin')(s), ...onNew('play')(s)] },
  ],
  async play(s) {
    const { engine, judge } = s;
    s.aimFor(2, s.by(3, 2, 1));
    let busy = true;
    const round = async (): Promise<void> => {
      busy = true;
      judge.reset();
      await s.put(1, 'lift-the-lights', { beat: DROP });
      await s.put(0, 'chai-and-chrome', { beat: DROP, play: true });
      engine.setCrossfader(0);
      judge.reset();
      busy = false;
      s.at(0);
    };
    /** The result may be heard for a moment before the slow song comes back. */
    const again = (): void => { busy = true; if (!s.result) s.after(3.5, () => { void round().catch(() => s.fail('song', 'The next song could not be loaded. Try the drill again.')); }); };
    await round();
    return {
      tick() {
        if (busy) return;
        if (judge.silence() > 5) { s.miss('gap', 'The room stood in silence for five seconds. The jump only works when the next song is already on its way.'); again(); return; }
        s.at(middle(s) ? 1 : 0);
      },
      transition(t) {
        if (busy) return;
        const own = (deck: DeckId): number => engine.decks[deck].track!.analysis!.grid.bpm;
        const quiet = (t.measures.silence * own(t.from)) / 60;
        const bpm = engine.bpm(t.to)!;
        if (t.measures.overlapBeats > 1.05) s.miss('blend', `Both songs were heard for ${t.measures.overlapBeats.toFixed(1)} beats, and at these tempos that is a traffic accident. End the first one, then start.`);
        else if (quiet > 4) s.miss('gap', `Silence for ${beatsText(quiet)}. Four is a breath, more is a mistake.`);
        else if (Math.abs(bpm / own(t.to) - 1) > 0.03) s.miss('stretched', `The new song ran at ${Math.round(bpm)} BPM instead of ${Math.round(own(t.to))}. Sync bent it to the slow one. Leave Sync off for a jump.`);
        else s.good('A clean jump. The room looked up, and then it moved.');
        again();
      },
    };
  },
  *demo(h, s) {
    yield* h.rounds(s, function* (i) {
      yield () => h.engine.decks[0].playing && s.room === 0 && h.engine.decks[1].track !== null && !h.engine.decks[1].playing && !s.desk.busy && h.engine.crossfader < 0.1;
      if (i === 0) { yield* echoOut(h); return; }
      h.say('Or with the brake: the record dies, and something new begins.');
      yield* h.move('crossfader', 0.5, 0.6);
      yield* h.pressAt('1.brake', 0, h.line(0, 4, 3));
      h.at = '2.play';
      yield* h.wait_(0.85);
      yield* h.press('2.play');
      yield* h.wait_(2);
    });
  },
};

/** `rise` is how much faster the song becomes. */
const RIDE = { rise: 0.08, beats: 64 };
const tempoRide: Drill = {
  id: '7.5', level: 7, title: 'Tempo ride', skills: ['tempo'], technique: true,
  why: 'A night speeds up without anybody noticing. The slider moves so slowly that only the DJ knows.',
  aim: (stars) => `Make the song 8% faster over 64 beats, such as from 100 to 108 BPM, never by more than ${[0, 1.6, 1.2, 0.9][stars]}% within one bar.${stars === 3 ? ' Then back down.' : ''}`,
  steps: [
    { text: 'Move the tempo slider of deck 1 down a little, bar by bar. The wheel makes the smallest steps.', on: ['1.pitch'] },
    { text: 'Hold it there for a bar.', on: ['1.bpm'] },
  ],
  async play(s) {
    const { engine } = s;
    const limit = s.by(0.016, 0.012, 0.009);
    s.aimFor(s.by(1, 1, 2), s.by(3, 2, 2));
    await s.put(0, 'paper-boats', { beat: 32, play: true, gain: trimKnob(8) });
    engine.setCrossfader(0);
    const own = engine.bpm(0)!;
    let [from, to] = [own, own * (1 + RIDE.rise)];
    const name = (bpm: number): string => String(Math.round(bpm));
    const announce = (): void => { s.call = `${name(from)} to ${name(to)} BPM`; s.changed(); };
    announce();
    let trail: { time: number; bpm: number }[] = [];
    let began: number | null = null;
    let arrived: number | null = null;
    /** After a slip the slider stays where it starts for a moment, even if his hand is still on it. */
    let rest = 0;
    const beatsSince = (time: number): number => ((engine.now() - time) * (from + to)) / 2 / 60;
    const start = (): number => (from / own - 1) * 100;
    const back = (): void => { engine.setPitch(0, start()); trail = []; began = null; arrived = null; rest = engine.now() + 2; s.at(0); };
    s.gauge = {
      label: 'Compared with an even climb', unit: 'BPM', within: 1.2, range: 5, digits: 1, ends: ['Behind', 'Ahead'],
      read: () => { if (began === null) return null; const plan = from + (to - from) * Math.min(1, beatsSince(began) / RIDE.beats); return (engine.bpm(0)! - plan) * Math.sign(to - from); },
    };
    return {
      act({ deck, name }) { if (deck === 0 && name === 'stop') s.after(0.4, () => engine.play(0)); },
      tick() {
        const now = engine.now();
        if (now < rest) { if (Math.abs(engine.decks[0].pitch - start()) > 1e-6) engine.setPitch(0, start()); return; }
        const bpm = engine.bpm(0)!;
        while (trail.length > 0 && ((now - trail[0]!.time) * bpm) / 60 > 4) trail.shift();
        const step = trail.reduce((most, p) => Math.max(most, Math.abs(bpm / p.bpm - 1)), 0);
        trail.push({ time: now, bpm });
        if (began === null && Math.abs(bpm - from) > 0.15) began = now;
        if (step > limit) { s.miss('obvious', `The tempo jumped by ${(step * 100).toFixed(1)}% within a bar, and people felt it in their knees. Back to ${name(from)}. Smaller steps.`); back(); return; }
        if (began === null) return;
        const beats = beatsSince(began);
        if (Math.abs(bpm - to) > 0.5) {
          arrived = null;
          s.at(0);
          if (beats > 100) { s.miss('too slow', `100 beats and still at ${bpm.toFixed(1)} BPM. About half a BPM in every bar gets you there. Back to ${name(from)}.`); back(); }
          return;
        }
        s.at(1);
        arrived ??= now;
        const took = beats - beatsSince(arrived);
        if (took < 54) { s.miss('too fast', `There in ${beatsText(took)}. Spread it over 64, half a BPM in every bar. Back to ${name(from)}.`); back(); return; }
        if (beatsSince(arrived) < 4) return;
        s.good(`${name(from)} to ${name(to)} in ${beatsText(took)}, and nobody looked up.`);
        if (s.result) return;
        [from, to] = [to, from];
        announce();
        trail = []; began = null; arrived = null;
        s.at(0);
      },
    };
  },
  *demo(h, s) {
    h.say('Half a BPM in every bar. Slower than you think.');
    yield* h.glide('1.pitch', pitchAt(h, 0, 8), 0, 66);
    h.say('Eight percent faster, and nobody noticed.');
    yield* h.beats(0, 6);
    if (s.goal === 1) return;
    h.say('And down again, just as slowly.');
    yield* h.glide('1.pitch', 0.5, 0, 70);
    yield* h.beats(0, 6);
  },
};

const CALLS: Move[] = ['bass swap', 'cut', 'echo out', 'filter fade', 'loop out', 'backspin'];
const TOUCH: Record<Move, (s: Stage) => string[]> = {
  'bass swap': (s) => [...onNew('sync', 'low', 'play')(s), ...onOld('low')(s), 'crossfader'],
  cut: (s) => [...onNew('sync', 'play')(s), 'crossfader'],
  'echo out': (s) => [...onOld('echoout')(s), ...onNew('play')(s), 'crossfader'],
  'filter fade': (s) => [...onNew('sync', 'play')(s), ...onOld('filter')(s), 'crossfader'],
  'loop out': (s) => [...onOld('loop')(s), ...onNew('sync', 'play')(s), 'crossfader'],
  backspin: (s) => [...onOld('backspin')(s), ...onNew('play')(s), 'crossfader'],
};
const calledOf = (s: Stage): Move | null => CALLS.find((c) => TECHNIQUE_NAMES[c] === s.call) ?? null;

const sixOnRequest: Drill = {
  id: '7.6', level: 7, title: 'Six on request', skills: ['flow', 'phrasing'], technique: true,
  why: 'Now they are tools. Somebody names one, and your hands already know where to go.',
  aim: (stars) => `The coach names a way out: bass swap, cut, echo out, filter fade, loop out or backspin. Do all six.${stars === 1 ? '' : ` You have ${[0, 0, 90, 60][stars]} seconds for each.`}`,
  steps: [{ text: 'Read the call, and leave the song that way.', on: (s) => { const call = calledOf(s); return call ? TOUCH[call](s) : []; } }],
  async play(s) {
    const { engine, judge } = s;
    const order = s.shuffle(CALLS);
    const seconds = s.by(Infinity, 90, 60);
    let since = 0;
    const play = await mixes(s, {
      songs: ['front-row-baraat', 'glass-garden', 'lift-the-lights', 'last-local'], goal: 6, allowed: s.by(5, 4, 3),
      handed() { since = engine.now(); s.call = TECHNIQUE_NAMES[order[s.count]!]; s.changed(); },
      tick() {
        if (judge.running || engine.now() - since <= seconds) return;
        since = engine.now();
        s.miss('slow', `${seconds} seconds went by without a way out. Hear the name and start with your hands, not with your head.`);
      },
      check(t) { const wanted = order[s.count]!; return t.technique === wanted ? null : wrongMove(t, wanted); },
      good: (t) => `${TECHNIQUE_NAMES[t.technique]}. ${['Five to go.', 'Four to go.', 'Halfway.', 'Two to go.', 'One left.', 'All six, in any order.'][Math.min(5, s.count)]!}`,
    });
    s.gauge = null;
    return play;
  },
  *demo(h, s) {
    while (!s.result) {
      yield () => s.result !== null || (calledOf(s) !== null && ready(h)());
      if (!s.result) yield* MOVES[calledOf(s)!](h, 16);
    }
  },
};

export const CLUB: Drill[] = [echo, cutOnDrop, spinBack, bigJump, tempoRide, sixOnRequest];
