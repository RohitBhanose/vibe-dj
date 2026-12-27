import { outline } from '@/pack/compose';
import { SONGS } from '@/pack/songs';
import { phraseBeats, timeAt, wrap } from '@/shared/music';
import { AUDIO } from '@/shared/tuning';
import { other, type DeckId } from '@/shared/types';
import { ready } from './bedroom';
import { Caller } from './caller';
import { beatsText, mixes } from './mixes';
import { at, onNew, onOld, pads } from './pair';
import type { Stage } from './stage';
import type { Drill } from './types';
import { introPlace, singsBetween } from './voice';

/** Level 6, "Loops and cues". */

const markTheMap: Drill = {
  id: '6.1', level: 6, title: 'Mark the map', skills: ['phrasing'],
  why: 'Hot cues are pencil marks in the song. Put them where phrases begin, and you can jump to any good moment.',
  aim: () => 'Set 4 hot cues on 4 different phrase starts while the song plays.',
  steps: [{ text: 'When a new phrase begins, press an empty pad. The eight lamps count the bars. You may skip ahead in the overview.', on: (s) => [...pads(0, 'hotcues', ...[1, 2, 3, 4].filter((n) => !s.engine.decks[0].hotCues[n - 1]))(s), '1.counter'] }],
  hide: (stars) => (stars === 3 ? ['waves', 'counter'] : stars === 2 ? ['counter'] : []),
  async play(s) {
    const { engine } = s;
    s.aimFor(4, s.by(4, 3, 2));
    await s.put(0, s.by('last-local', 'glass-garden', 'front-row-baraat'), { beat: 24, play: true });
    engine.setCrossfader(0);
    const grid = engine.grid(0)!;
    const size = phraseBeats(grid);
    const known = new Map<number, number>();
    return {
      act({ deck, name }) { if (deck === 0 && name === 'stop') s.after(0.4, () => engine.play(0)); },
      tick() {
        engine.decks[0].hotCues.forEach((cue, i) => {
          if (!cue) { known.delete(i); return; }
          if (known.has(i)) return;
          const beat = ((cue.time - timeAt(grid, 0)) * grid.bpm) / 60;
          const off = wrap(beat, size);
          const phrase = Math.round(beat / size);
          if (Math.abs(off) > 0.6) {
            engine.deleteHotCue(0, i);
            const bars = Math.abs(off) / 4;
            s.miss('off the phrase', `That was ${bars < 1 ? beatsText(Math.abs(off)) : `${Math.round(bars)} ${Math.round(bars) === 1 ? 'bar' : 'bars'}`} ${off > 0 ? 'after' : 'before'} the phrase began. The pad is empty again. Wait for the next one.`);
          } else if ([...known.values()].includes(phrase)) {
            engine.deleteHotCue(0, i);
            s.miss('twice', 'This phrase is marked already. Find another one.');
          } else {
            known.set(i, phrase);
            s.good(['', 'Marked. Three more.', 'Two on the map.', 'Three. One to go.', 'Four doors into the same song.'][Math.min(4, s.count + 1)]!);
          }
        });
      },
    };
  },
  *demo(h) {
    h.say('Eight bars, and the song turns the page. Press a pad as it turns.');
    for (let i = 0; i < 4; i++) {
      yield* h.pressAt(`1.pad${i + 1}`, 0, h.line(0, 32, 2));
      h.say(['', 'The crash cymbal gives it away.', 'Count along: one bar, two bars, up to eight.', 'One more.', ''][i + 1]!);
    }
  },
};

const loopIt: Drill = {
  id: '6.2', level: 6, title: 'Loop it', skills: ['phrasing'], technique: true,
  why: 'A loop stops time while the beat goes on. Halve it, and the tension climbs until you let go.',
  aim: (stars) => `Loop 4 beats and hold them for 16. Halve the loop twice, then leave it on a beat, within ${[0, 0.25, 0.2, 0.14][stars]} of a beat.${stars === 1 ? '' : ' Twice.'}`,
  steps: [
    { text: 'Press Loop on the one. Four beats go round.', on: ['1.loop'] },
    { text: 'Let it turn four times: 16 beats.', on: ['1.overview'] },
    { text: 'Halve it, and halve it again. Now one beat repeats.', on: ['1.loophalf'] },
    { text: 'Press Loop once more, right on a beat, and the song goes on.', on: ['1.loop'] },
  ],
  async play(s) {
    const { engine } = s;
    const limit = s.by(0.25, 0.2, 0.14);
    s.aimFor(s.by(1, 2, 2), s.by(4, 3, 2));
    await s.put(0, 'lift-the-lights', { beat: 128, play: true });
    engine.setCrossfader(0);
    let since: number | null = null;
    let smallest = 4;
    const beats = (): number => (since === null ? 0 : ((engine.now() - since) * engine.bpm(0)!) / 60);
    const stop = (): void => { since = null; smallest = 4; s.at(0); };
    return {
      act({ deck, name, time }) {
        if (deck !== 0) return;
        if (name === 'stop') { stop(); s.after(0.4, () => engine.play(0)); return; }
        if (name === 'loop' && since === null) {
          const { beats: size } = engine.decks[0].loop!;
          if (Math.abs(size - 4) > 0.01) { engine.loopOff(0); engine.decks[0].loopBeats = 4; s.miss('wrong length', `That loop is ${beatsText(size)} long. This one starts with 4.`); return; }
          since = time;
          s.at(1);
          return;
        }
        if (name !== 'loop off' || since === null) return;
        const off = wrap(engine.beat(0, time)!, 1);
        const [held, size] = [beats(), smallest];
        stop();
        engine.decks[0].loopBeats = 4;
        if (held < 15.5) s.miss('too soon', `The loop ran for ${beatsText(held)}. Give it 16, so the floor notices that something is coming.`);
        else if (size > 1.01) s.miss('not halved', `You left with ${beatsText(size)} in the loop. Halve it twice first, down to one beat. That is what builds the tension.`);
        else if (Math.abs(off) > limit) s.miss('off the beat', `You let go ${Math.abs(off).toFixed(1)} of a beat too ${off > 0 ? 'late' : 'early'}, so the groove tripped. Press exactly with the kick.`);
        else s.good('Out on the beat. Hear how big it feels when the song comes back?');
      },
      tick() {
        const { loop } = engine.decks[0];
        if (since === null || !loop) return;
        if (loop.beats < smallest - 0.001) {
          if (beats() < 15.5) { const held = beats(); stop(); engine.loopOff(0); engine.decks[0].loopBeats = 4; s.miss('too soon', `You halved it after ${beatsText(held)}. Hold the four beats for 16 first.`); return; }
          smallest = loop.beats;
        }
        s.at(beats() < 15.5 ? 1 : smallest > 1.01 ? 2 : 3);
      },
    };
  },
  *demo(h, s) {
    yield* h.rounds(s, function* () {
      h.say('Loop on the one.');
      yield* h.pressAt('1.loop', 0, h.line(0, 4, 3));
      h.say('Round it goes. One, two, three, four times.');
      yield* h.beats(0, 16.2);
      h.say('Half. And half again.');
      yield* h.press('1.loophalf');
      yield* h.beats(0, 3);
      yield* h.press('1.loophalf');
      yield* h.beats(0, 2);
      h.say('And out, with the kick.');
      yield* h.pressOnLine('1.loop', 0, 1, 1);
      yield* h.beats(0, 6);
    });
  },
};

/** Jump a playing deck, on the phrase, to so many beats before its last note. */
function nearTheEnd(s: Stage, deck: DeckId, beats: number): void {
  const { engine } = s;
  const { track } = engine.decks[deck];
  const grid = engine.grid(deck)!;
  const last = Math.floor(((track!.duration - timeAt(grid, 0)) * grid.bpm) / 60 / 32) * 32;
  const goal = last - beats;
  engine.beatjump(deck, Math.round((goal - engine.beat(deck)!) / 4) * 4);
}

const rescueOutro: Drill = {
  id: '6.3', level: 6, title: 'Rescue the outro', skills: ['flow', 'phrasing'], technique: true,
  why: 'The song is nearly over and the next one is not in yet. A loop buys you all the time you need.',
  aim: (stars) => `The song ends in about 15 seconds. Loop it, and still make a blend of ${[0, 32, 48, 64][stars]} beats.${stars === 1 ? '' : ' Twice.'}`,
  steps: [
    { text: 'Loop the old song now, before it runs out. The loop keeps its drums going.', on: onOld('loop') },
    { text: 'Sync the new song and start it on the one.', on: onNew('sync', 'play') },
    { text: 'Take your time. Both play together until the blend is long enough.', on: ['crossfader'] },
    { text: 'Slide across.', on: ['crossfader'] },
  ],
  play(s) {
    const { engine, judge } = s;
    const goal = s.by(32, 48, 64);
    s.endless = false;
    return mixes(s, {
      songs: ['lift-the-lights', 'front-row-baraat', 'glass-garden', 'last-local'], goal: s.by(1, 2, 2), allowed: s.by(3, 2, 2),
      ending: 28,
      handed: (deck) => { nearTheEnd(s, other(deck), 28); s.say('This song is on its last bars.', 'warn'); },
      tick() {
        const r = judge.running;
        const old = engine.decks[s.room];
        s.at(!old.loop && !r ? 0 : !r ? 1 : r.overlapBeats < goal ? 2 : 3);
      },
      check(t) {
        const beats = t.measures.overlapBeats;
        return beats < goal - 0.5 ? { code: 'too short', text: `The blend lasted ${beatsText(beats)}, and this one needs ${goal}. While the loop turns, nothing can run out.` } : null;
      },
      good: (t) => `${beatsText(t.measures.overlapBeats)} together, from a song that was already over.`,
    });
  },
  *demo(h, s) {
    yield* h.rounds(s, function* () {
      yield ready(h);
      const from = s.room, to = other(from);
      yield () => h.engine.position(from) > h.engine.decks[from].track!.duration * 0.8;
      h.say('It is nearly over. Loop four beats.');
      yield* h.pressAt(at(from, 'loop'), from, h.line(from, 4, 2));
      h.say('Now there is no hurry. Sync, and start on the one.');
      yield* h.press(at(to, 'sync'));
      yield* h.pressOnLine(at(to, 'play'), from, 4, 3, AUDIO.startLead);
      yield* h.move('crossfader', 0.5, 1.5);
      h.say('The old song could go on like this forever.');
      yield* h.beats(to, s.by(33, 49, 65));
      yield* h.move('crossfader', h.side(to), 1.5);
      yield* h.wait_(1);
    });
  },
};

const calledShots: Drill = {
  id: '6.4', level: 6, title: 'Called shots', skills: ['phrasing'],
  why: 'Knowing your cues is one thing. Hitting the right one on the bar line, when it counts, is another.',
  aim: (stars) => `The coach calls a cue. Press that pad on the next bar line, within ${['', '1 beat', '0.6 of a beat', '0.35 of a beat'][stars]}. Eight hits.`,
  steps: [{ text: 'Read the number, count to the end of the bar, press on the one.', on: (s) => (s.call ? pads(0, 'hotcues', Number(s.call.slice(-1)))(s) : []) }],
  hide: (stars) => (stars === 3 ? ['waves', 'counter'] : []),
  async play(s) {
    const { engine } = s;
    const limit = s.by(1, 0.6, 0.35);
    s.aimFor(8, s.by(5, 4, 3));
    await s.put(0, 'front-row-baraat', { beat: 128, play: true });
    engine.setCrossfader(0);
    const grid = engine.grid(0)!;
    [32, 64, 128, 192].forEach((beat, i) => engine.setHotCue(0, i, timeAt(grid, beat)));
    const caller = new Caller(s, { names: ['Cue 1', 'Cue 2', 'Cue 3', 'Cue 4'], limit, wrong: (hit, called) => `That was cue ${hit + 1}, and the call was cue ${called + 1}.` });
    return {
      act({ deck, name, time, cue }) {
        if (deck !== 0) return;
        if (name === 'stop') s.after(0.4, () => engine.play(0));
        else if (name === 'jump' && cue !== undefined) caller.hit(cue, time);
      },
      tick: () => caller.tick(),
    };
  },
  *demo(h, s) {
    h.say('The number is the pad. The press lands on the one.');
    while (!s.result) {
      yield () => s.call !== null || s.result !== null;
      if (s.result) return;
      yield* h.pressAt(`1.pad${s.call!.slice(-1)}`, 0, h.line(0, 4, 2.2));
      yield* h.wait_(0.4);
    }
  },
};

/** Beats at which somebody sings in a practice song, as a check for a loop from beat to beat. */
export function singsIn(slug: string, from: number, to: number): boolean {
  const song = SONGS.find((x) => x.slug === slug)!;
  const size = song.beatsPerBar * 8;
  return outline(song).sections.some((part, i) => (part === 'vocal' || part === 'vocal2') && from < (i + 1) * size - 0.5 && to > i * size + 0.5);
}

const noIntro: Drill = {
  id: '6.5', level: 6, title: 'No intro', skills: ['phrasing', 'flow'], technique: true,
  practice: { all: false, stems: [1], why: 'Deck 2 plays a practice song because none of your own has stems yet. Press Make stems for this list in Full desk.' },
  why: 'Many Bollywood songs start with the voice at once. Loop a part without singing and you have an intro.',
  aim: (stars) => `Bring the new song in on an instrumental loop, for ${[0, 8, 16, 16][stars]} beats or more. Then let the loop go and slide across.`,
  steps: [
    { text: 'Deck 2 starts on the voice. Find a part without singing. Cue 1 or Beatjump takes you there.', on: (s) => ['2.overview', ...pads(1, 'hotcues', 1)(s)] },
    { text: 'Loop it there, 4 beats or more.', on: ['2.loop'] },
    { text: 'Sync, and start the loop on the one. It is your intro.', on: ['2.sync', '2.play', 'crossfader'] },
    { text: 'Leave the loop, and slide across while the song goes on.', on: ['2.loop', 'crossfader'] },
  ],
  async play(s) {
    const { engine, judge } = s;
    const need = s.by(8, 16, 16);
    const slug = 'dil-on-the-line';
    s.aimFor(1, s.by(4, 3, 2));
    let sings = (from: number, to: number): boolean => singsIn(slug, from, to);
    const hand = async (): Promise<void> => {
      const own = s.hasStems ? await s.putOwn(1, slug, (voice) => introPlace(voice)) : null;
      if (own) {
        const voice = s.library.voice(engine.decks[1].track!.id)!;
        sings = (from, to) => singsBetween(voice, from, to);
        s.stand(1, own.from);
      } else {
        sings = (from, to) => singsIn(slug, from, to);
        s.noPart();
        await s.put(1, slug, { known: true });
      }
      const { from, gap } = own ?? { from: 0, gap: 32 };
      s.jump = gap - from;
      // With help, cue 1 already stands where nobody sings.
      if (s.stars === 1) engine.setHotCue(1, 0, timeAt(engine.grid(1)!, gap));
    };
    // His song with a voice goes on first, so that the song under it is chosen to suit its tempo.
    const voiceFirst = s.hasStems;
    if (voiceFirst) await hand();
    await s.put(0, 'front-row-baraat', { beat: 128, play: true });
    engine.setCrossfader(0);
    if (voiceFirst) s.reach(1); else await hand();
    let looped = 0, last = engine.now();
    let sang = false, busy = false;
    let fresh = 0;
    const again = (): void => {
      if (s.result) return;
      busy = true;
      s.after(0.6, () => {
        judge.reset();
        void hand().then(() => { engine.resetDeck(0); engine.setCrossfader(0); if (!engine.decks[0].playing) engine.play(0); looped = 0; sang = false; busy = false; fresh = engine.now(); s.at(0); }, () => s.fail('song', 'The song could not be loaded. Try the drill again.'));
      });
    };
    return {
      tick() {
        const now = engine.now();
        const dt = now - last;
        last = now;
        if (busy) return;
        const { loop, playing } = engine.decks[1];
        const running = judge.running;
        const grid = engine.grid(1)!;
        const inVoice = (time: number, beats: number): boolean => { const b = ((time - timeAt(grid, 0)) * grid.bpm) / 60; return sings(b, b + beats); };
        if (running?.to === 1 && playing) {
          if (loop && !inVoice(loop.start, loop.beats)) looped += (dt * engine.bpm(1)!) / 60;
          else if (looped < need && inVoice(engine.position(1), 0.1)) sang = true;
        }
        if (running?.to === 1 && sang) { s.miss('voice too early', 'Two voices at once. The new song sang over the old one. Loop a part without singing and bring in that.'); again(); return; }
        s.at(running?.to === 1 && looped >= need ? 3 : !loop ? (inVoice(engine.position(1), 0.1) ? 0 : 1) : 2);
      },
      transition(t) {
        if (t.to !== 1 || busy) return;
        if (looped < need - 0.5) { s.miss('no intro', `The loop was heard for ${beatsText(looped)}, and the intro needs ${need}. Let it turn while both songs play.`); again(); } else if (engine.decks[1].loop) { s.miss('stuck', 'The old song has left, and the new one still goes round in its loop. Let go of the loop before you slide across.'); again(); } else s.good(`${beatsText(looped)} of intro that nobody ever recorded. You made it.`);
      },
      // His hand may still be on the crossfader when the decks go back to the start. That silence is not his fault.
      gap() { if (busy || engine.now() - fresh < 6) return; s.miss('gap', 'The room went quiet. Keep the old song running until the new one is in.'); again(); },
    };
  },
  *demo(h, s) {
    h.say('This song starts on the voice. No room for a mix.');
    yield* h.wait_(1.2);
    if (s.stars === 1) { h.say('Cue 1 stands where nobody sings.'); yield* h.hold('2.pad1', () => true); yield* h.wait_(0.3); } else {
      h.say(`Jump ${s.jump > 0 ? 'ahead' : 'back'} 32 beats, to where nobody sings.`);
      yield* h.press('2.padpage');
      yield* h.press(s.jump > 0 ? '2.pad8' : '2.pad7');
    }
    h.say('Loop eight beats of it. That is the intro.');
    yield* h.press('2.loop');
    yield* h.press('2.loopdouble');
    yield* h.press('2.sync');
    yield* h.startOn(1, 32, 3);
    yield* h.move('crossfader', 0.5, 1.2);
    h.say('Both beats run, and nobody sings over anybody.');
    // Counted on the new deck, which runs at half the pace when Sync plays it in half time.
    yield* h.beats(1, 18);
    h.say('Now let the loop go. The song can begin.');
    yield* h.pressOnLine('2.loop', 1, 4, 1);
    yield* h.move('crossfader', 1, 1.5);
    yield* h.wait_(1);
  },
};

export const LOOPS: Drill[] = [markTheMap, loopIt, rescueOutro, calledShots, noIntro];
