import { trimKnob } from '@/shared/curves';
import { wrap } from '@/shared/music';
import { JUDGE } from '@/shared/tuning';
import { other, type DeckId } from '@/shared/types';
import { ready } from './bedroom';
import type { Hands, Script } from './hands';
import { beatsText, mixes } from './mixes';
import { at, joinIn, onNew, onOld, together } from './pair';
import type { Stage } from './stage';
import type { Drill } from './types';

/** Level 4, "Own the mixer". */

const levelMatch: Drill = {
  id: '4.1', level: 4, title: 'Level match', skills: ['loudness'],
  why: 'Some songs are made quieter than others. Bring one in untouched and the whole room sags.',
  aim: (stars) => `Set Gain so that the new song is within ${[0, 2.5, 2, 1.2][stars]} dB of the other, then leave it for 3 seconds. Two songs.`,
  steps: [
    { text: 'Slide the crossfader over and back. Which song is stronger?', on: ['crossfader'] },
    { text: 'Turn the Gain knob of the new song until both feel equally strong. One dB is about the smallest step an ear can notice.', on: onNew('gain') },
    { text: 'Hands off, and listen for 3 seconds.', on: ['crossfader'] },
  ],
  hide: (stars) => (stars === 3 ? ['meters'] : []),
  async play(s) {
    const { engine } = s;
    const limit = s.by(2.5, 2, 1.2);
    s.aimFor(2, s.by(4, 3, 2));
    // The player slides across to hear that the songs are not equal. That is listening, not mixing.
    s.mixes = false;
    let fresh: DeckId = 1;
    let last = 0, since = 0, lastClip = -9;
    let moved = false, busy = true;
    const watch = (): void => { s.focus = fresh; last = engine.decks[fresh].knobs.gain; moved = false; busy = false; since = engine.now(); s.at(0); };
    const gap = (): number => engine.loudness(fresh) - engine.loudness(other(fresh));
    await s.put(0, 'monsoon-letters');
    await s.put(1, 'paper-boats', { match: true });
    engine.setCrossfader(0);
    together(s);
    watch();
    s.gauge = { label: 'Difference in loudness', unit: 'dB', within: limit, range: 12, digits: 1, ends: ['New song too quiet', 'New song too loud'], read: () => (busy ? null : gap()) };
    /** Now the other way round: a song somebody left far too loud. */
    const second = async (): Promise<void> => {
      busy = true;
      fresh = 0;
      engine.setCrossfader(1);
      await s.put(0, 'corner-shop-gold', { beat: 128, match: true, gain: trimKnob(s.by(7, 6, 5)) });
      joinIn(s, 0);
      s.say('Next song. Whoever played it last left its Gain turned up.');
      watch();
    };
    return {
      clip() {
        if (busy || engine.now() - lastClip < 4) return;
        lastClip = engine.now();
        s.miss('clip', 'That was louder than the desk can carry, so it crackled. Bring the loud song down instead of the quiet one up.');
      },
      tick() {
        if (busy) return;
        const now = engine.now();
        const knob = engine.decks[fresh].knobs.gain;
        if (knob !== last) { last = knob; since = now; moved = true; }
        const heard = Math.abs(engine.crossfader - other(fresh)) > 0.3;
        if (!moved) { if (heard) s.at(1); return; }
        const still = now - since;
        const db = gap();
        const close = Math.abs(db) <= limit;
        s.at(close && still > 0.5 ? 2 : 1);
        if (close && still >= 3) {
          busy = true;
          s.good(`${Math.abs(db).toFixed(1)} dB apart. Nobody will notice the change.`);
          if (!s.result) s.after(1.5, () => { void second().catch(() => s.fail('song', 'The next song could not be loaded. Try the drill again.')); });
        } else if (!close && still >= 6) {
          moved = false;
          s.miss('off', `Still ${Math.abs(db).toFixed(0)} dB too ${db > 0 ? 'loud' : 'quiet'}. Compare the kick drums, not the voices.`);
        }
      },
    };
  },
  *demo(h, s) {
    for (const [round, fresh] of ([1, 0] as DeckId[]).entries()) {
      // The gauge is empty while the drill puts on the next song.
      yield () => s.count === round && s.gauge !== null && s.gauge.read() !== null && h.engine.decks[fresh].playing;
      yield* h.wait_(0.6);
      h.say('Over to the new song, and back. One is clearly weaker.');
      yield* h.move('crossfader', h.side(fresh), 0.5);
      yield* h.wait_(1.3);
      yield* h.move('crossfader', h.side(other(fresh)), 0.5);
      yield* h.wait_(1);
      h.say('Gain sets how strong a song is before it reaches the fader.');
      const { loudness } = h.engine.decks[fresh].track!.analysis!;
      yield* h.move(at(fresh, 'gain'), trimKnob(h.engine.loudness(other(fresh)) - loudness), 1.6);
      h.say('Compare again. The kick drums hit equally hard.');
      yield* h.move('crossfader', h.side(fresh), 0.5);
      yield* h.wait_(3.2);
    }
  },
};

/** Open means loud enough to fight with another bassline. */
const open = (s: Stage, deck: DeckId): boolean => s.engine.bassOpen(deck) >= JUDGE.bass.openGain;

const bassSwap: Drill = {
  id: '4.2', level: 4, title: 'Bass swap', skills: ['bass', 'phrasing'], technique: true,
  why: 'Two basslines at once turn to mud. Trade them on the one, and nobody hears a seam.',
  aim: (stars) => `Close one bass and open the other on the one. 3 swaps, both open for at most ${['', '2 beats', '1 beat', 'half a beat'][stars]}.`,
  steps: [
    { text: 'Both songs play, but only one has its bass. Rest on its Low knob and count the bar.', on: onOld('low') },
    { text: 'Just before the one, turn it all the way down. On the one, open the other. A double-click puts a knob back in the middle.', on: onNew('low') },
  ],
  hide: (stars) => (stars === 3 ? ['waves'] : []),
  async play(s) {
    const { engine } = s;
    const limit = s.by(2, 1, 0.5);
    s.aimFor(3, s.by(4, 3, 2));
    await s.put(0, 'front-row-baraat');
    await s.put(1, 'lift-the-lights', { match: true });
    engine.setCrossfader(0.5);
    engine.setKnob(1, 'low', 0);
    together(s);
    let old: DeckId = 0;
    /** When the first of the two knobs moved, and which state that left. */
    let since: { time: number; both: boolean; told: boolean } | null = null;
    s.focus = 1;
    return {
      tick() {
        const fresh = other(old);
        const [a, b] = [open(s, old), open(s, fresh)];
        const now = engine.now();
        if (a && !b) { since = null; s.at(0); return; }
        if (a === b) {
          if (!since || since.both !== a) since = { time: now, both: a, told: false };
          s.at(1);
          const beats = ((now - since.time) * engine.bpm(old)!) / 60;
          if (since.told || beats < (a ? limit + 4 : 6)) return;
          since.told = true;
          if (a) s.miss('both open', 'Two basslines at once. Hear how it rumbles? Close the old one as you open the new.');
          else s.miss('hole', 'No bass at all, and the floor lost its feet. Close and open within two beats.');
          return;
        }
        // The new one is open, the old one is shut: the swap is done.
        const beats = since ? ((now - since.time) * engine.bpm(old)!) / 60 : 0;
        const phase = wrap(engine.beat(old)!, 4);
        const { both = false, told = false } = since ?? {};
        since = null;
        old = fresh;
        s.focus = other(old);
        s.at(0);
        if (told) return;
        if (both && beats > limit) s.miss('both open', `Both basslines ran for ${beats.toFixed(1)} beats. ${limit === 0.5 ? 'Half a beat' : beatsText(limit)} is the most. Close the old one first.`);
        else if (!both && beats > 2.2) s.miss('hole', `The room had no bass for ${beats.toFixed(1)} beats. Have both knobs ready and do it in one breath.`);
        else if (Math.abs(phase) > 1.1) s.miss('off the one', `A clean trade, but on beat ${Math.floor(((phase % 4) + 4) % 4) + 1}. Do it as the bar turns, on the one.`);
        else s.good(['', 'Swapped on the one. Now back the other way.', 'Twice. One more.', 'Three swaps, one groove.'][Math.min(3, s.count + 1)]!);
      },
    };
  },
  *demo(h, s) {
    for (let i = 0; i < 3; i++) {
      const old: DeckId = open(s, 0) ? 0 : 1;
      const fresh = other(old);
      h.say('Rest on the Low knob that is open. Count: one, two, three, four.');
      yield* h.reach(at(old, 'low'));
      yield* h.beat(old, h.line(old, 4, 5), 0.3 + h.manner.reach);
      h.say('Down with the old bass, up with the new one, on the one.');
      yield* h.move(at(old, 'low'), 0, 0.2);
      yield* h.move(at(fresh, 'low'), 0.5, 0.1);
      yield* h.beats(old, 5);
    }
  },
};

const filterFade: Drill = {
  id: '4.3', level: 4, title: 'Filter fade', skills: ['flow', 'bass'], technique: true,
  why: 'The filter makes a song thinner and thinner until it is only a whisper. It is the smoothest way out there is.',
  aim: () => 'Let the new song join, then close the filter of the old one over 8 to 24 beats and slide across. Twice.',
  steps: [
    { text: 'Sync the new song and start it on the one.', on: onNew('sync', 'play') },
    { text: 'Open the crossfader halfway.', on: ['crossfader'] },
    { text: 'Turn the Filter of the old song slowly to one side, all the way.', on: onOld('filter') },
    { text: 'Slide across.', on: ['crossfader'] },
  ],
  play(s) {
    const { judge } = s;
    let fade: { of: number; from: number | null; peak: number; until: number } = { of: -1, from: null, peak: 0, until: 0 };
    return mixes(s, {
      songs: ['glass-garden', 'last-local', 'lift-the-lights', 'front-row-baraat'], goal: 2, allowed: s.by(3, 2, 1),
      tick() {
        const r = judge.running;
        const next = s.engine.decks[other(s.room)];
        if (!r || !judge.last) { s.at(next.playing ? 1 : 0); return; }
        if (fade.of !== r.start) fade = { of: r.start, from: null, peak: 0, until: 0 };
        const shut = Math.abs(judge.last.decks[r.from].filter);
        if (shut > 0.05) fade.from ??= r.overlapBeats;
        if (shut > fade.peak + 0.005) { fade.peak = shut; fade.until = r.overlapBeats; }
        s.at(s.engine.crossfader > 0.25 && s.engine.crossfader < 0.75 && shut < 0.6 ? 2 : shut >= 0.6 ? 3 : 1);
      },
      check() {
        const beats = fade.from === null ? 0 : fade.until - fade.from;
        if (fade.peak < 0.6) return { code: 'not shut', text: fade.peak < 0.1 ? 'The filter never moved, so the old song simply got quieter. Turn it to one side while both play.' : 'The filter stopped halfway, so the old song was still full when it left. Turn it all the way to the end.' };
        if (beats < 7.5) return { code: 'too fast', text: `You closed the filter in ${beatsText(beats)}. Take at least 8, so the ear can follow it out.` };
        if (beats > 24.5) return { code: 'too slow', text: `That fade took ${beatsText(beats)}. After 24 the room waits for something to happen.` };
        return null;
      },
      good: () => `Closed over ${beatsText(fade.until - (fade.from ?? 0))}. It left like a tide.`,
    });
  },
  *demo(h, s) {
    yield* h.rounds(s, function* () {
      yield ready(h);
      const from = s.room, to = other(from);
      yield* h.press(at(to, 'sync'));
      h.say('The new song joins on the phrase.');
      yield* h.startOn(to, 32, 3);
      yield* h.glide('crossfader', 0.5, from, 2);
      h.say('Now turn the filter of the old song, slowly, over four bars.');
      yield* h.glide(at(from, 'filter'), 1, from, 15);
      h.say('Only a whisper is left. Slide across.');
      yield* h.glide('crossfader', h.side(to), from, 2);
      yield* h.wait_(0.8);
    });
  },
};

/** Everything of level 4 in one mix. The good bots of later drills and gigs use it as well. */
export function* cleanBlend(h: Hands, beats: number, { size = 32, sync = true } = {}): Script {
  const { engine } = h;
  yield ready(h);
  const from = h.s.room, to = other(from);
  h.say('First the level: Gain, before anybody hears it.');
  yield* h.move(at(to, 'gain'), trimKnob(engine.loudness(from) - engine.decks[to].track!.analysis!.loudness), 0.8);
  h.say('Bass out, so that it cannot fight.');
  yield* h.move(at(to, 'low'), 0, 0.4);
  if (sync && !engine.decks[to].sync) yield* h.press(at(to, 'sync'));
  h.say('Start on the phrase.');
  yield* h.startOn(to, size, 3);
  yield* h.glide('crossfader', 0.5, from, 2);
  const start = engine.beat(from)!;
  yield* h.reach(at(from, 'low'));
  yield* h.beat(from, Math.ceil((start + beats / 2) / 4) * 4, 0.3 + h.manner.reach);
  h.say('Trade the bass on the one.');
  yield* h.move(at(from, 'low'), 0, 0.2);
  yield* h.move(at(to, 'low'), 0.5, 0.1);
  yield* h.beat(from, start + beats);
  h.say('And let the old song go.');
  yield* h.glide('crossfader', h.side(to), from, 3);
  yield* h.wait_(0.8);
}

const together16: Drill = {
  id: '4.4', level: 4, title: 'Clean blend', skills: ['loudness', 'bass', 'phrasing'], technique: true,
  why: 'Level, bass and time together. This is the mix that people mean when they say they never heard it happen.',
  aim: (stars) => `Two blends of 16 beats or more, with both basslines open for at most ${[0, 6, 4, 2][stars]} beats and the songs within ${[0, 4, 3, 2][stars]} dB.`,
  steps: [
    { text: 'Before it plays: match its Gain, turn its Low down.', on: onNew('gain', 'low') },
    { text: 'Sync, and start it on the one.', on: onNew('sync', 'play') },
    { text: 'Open the crossfader halfway, and swap the bass after two or four bars.', on: (s) => ['crossfader', ...onOld('low')(s), ...onNew('low')(s)] },
    { text: 'After 16 beats or more, slide across.', on: ['crossfader'] },
  ],
  play: (s) => mixes(s, {
    songs: ['monsoon-letters', 'paper-boats', 'corner-shop-gold', 'paper-boats'], goal: 2, allowed: s.by(3, 2, 1),
    tick() {
      const r = s.judge.running;
      const fresh = other(s.room);
      s.at(r ? (r.overlapBeats >= 16 ? 3 : 2) : s.engine.decks[fresh].sync || s.engine.decks[fresh].knobs.low < 0.2 ? 1 : 0);
    },
    check(t) {
      const { overlapBeats: beats, bassBeats, loudnessDb } = t.measures;
      if (beats < 15.5) return { code: 'too short', text: `Only ${beatsText(beats)} together. Give a clean blend at least 16.` };
      if ((bassBeats ?? 0) > s.by(6, 4, 2) + 0.1) return { code: 'two basses', text: `Both basslines ran for ${beatsText(bassBeats!)}. Bring the new song in with its Low down, and swap.` };
      if (Math.abs(loudnessDb ?? 0) > s.by(4, 3, 2)) return { code: 'loudness', text: `The new song was ${Math.abs(loudnessDb!).toFixed(0)} dB too ${loudnessDb! > 0 ? 'loud' : 'quiet'}. Match its Gain before you bring it in.` };
      return null;
    },
    good: (t) => `${beatsText(t.measures.overlapBeats)}, one bassline, one level. Clean.`,
  }),
  *demo(h, s) { yield* h.rounds(s, () => cleanBlend(h, 22)); },
};

export const MIXER: Drill[] = [levelMatch, bassSwap, filterFade, together16];
