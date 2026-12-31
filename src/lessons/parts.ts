import { SAMPLE_NAMES } from '@/pack/samples';
import { wrap } from '@/shared/music';
import { DRUMS, STEMS, type DeckId, type PartName } from '@/shared/types';
import { Caller } from './caller';
import { setTempo } from './ears';
import { beatsText, offsetGauge } from './mixes';
import { padPage } from './moves';
import { DROP, joinIn, pads } from './pair';
import type { Stage } from './stage';
import type { Drill } from './types';
import { sungStretch } from './voice';

/** Level 8, "Stems and pads". */

/** Where a practice song sings. */
const VOICE = 64;

/** Keep a song inside one of its phrases. It goes round without a seam, so a voice never ends in the middle of a drill. */
function stay(s: Stage, deck: DeckId, from: number, size = 32): void {
  const { playing, loop, mode } = s.engine.decks[deck];
  if (playing && !loop && mode === 'normal' && s.engine.beat(deck)! >= from + size) s.engine.beatjump(deck, -size);
}
const missing = (s: Stage, deck: DeckId): PartName[] => [...STEMS, ...(s.engine.partOn(deck, 'drums') ? DRUMS : [])].filter((x) => !s.engine.partOn(deck, x));
const ofBeat = (limit: number): string => (limit === 1 ? '1 beat' : `${limit} of a beat`);
const SPOKEN: Partial<Record<PartName, string>> = { melody: 'instruments', hihat: 'hi-hat' };
const ONE = 'It plays a practice song because none of your own has stems yet.';
const TWO = 'It plays practice songs because fewer than two of your own have stems.';

/** A band on deck 1 and a singer on deck 2, the player's own when both can be. Returns the beats on which they stand. */
async function duet(s: Stage, band: string, singer: string, beat: number): Promise<[number, number]> {
  const voice = s.hasStems ? await s.putOwn(1, singer, sungStretch) : null;
  if (voice !== null) {
    let from = await s.putOwn(0, band, (v) => sungStretch(v) ?? beat);
    // None of the player's other songs is near in tempo, so a practice song is the band for their singer.
    const near = from === null ? s.nearest(0) : null;
    if (near) { await s.putTrack(0, near); from = beat; }
    if (from !== null) {
      s.stand(0, from);
      s.stand(1, voice);
      s.reach(1);
      return [from, voice];
    }
  }
  s.noPart();
  s.engine.eject(1);
  await s.put(0, band, { beat, known: true });
  await s.put(1, singer, { beat: VOICE, known: true });
  return [beat, VOICE];
}

const dropVocal: Drill = {
  id: '8.1', level: 8, title: 'Drop the vocal', skills: ['phrasing'],
  why: 'Take the voice away and the room sings it for you. Give it back on the one, and they cheer.',
  aim: (stars) => `Take the voice out for 8 beats and bring it back on the one, within ${ofBeat([1, 1, 0.6, 0.35][stars]!)}. ${stars === 1 ? 'Twice.' : 'Three times.'}`,
  steps: [
    { text: 'Turn the pads of deck 1 to the Stems page.', on: pads(0, 'stems', 1) },
    { text: 'On the one, press Vocal. The voice is gone, and the band plays on.', on: pads(0, 'stems', 1) },
    { text: 'Count 8 beats. On the next one, press Vocal again.', on: pads(0, 'stems', 1) },
  ],
  hide: (stars) => (stars === 3 ? ['waves', 'counter'] : []),
  async play(s) {
    const { engine } = s;
    const limit = s.by(1, 0.6, 0.35);
    s.aimFor(s.by(2, 3, 3), s.by(4, 3, 2));
    const from = await s.putVoice(0, 'front-row-baraat', sungStretch, VOICE);
    engine.play(0);
    engine.setCrossfader(0);
    let out: number | null = null;
    const held = (time: number): number => (out === null ? 0 : ((time - out) * engine.bpm(0)!) / 60);
    return {
      act({ deck, name, time }) {
        if (deck !== 0) return;
        if (name === 'stop') { s.after(0.4, () => engine.play(0)); return; }
        if (name !== 'stem') return;
        const sings = engine.decks[0].stems.vocal;
        if (!sings) { out ??= time; return; }
        if (out === null) return;
        const beats = held(time);
        const off = wrap(engine.beat(0, time)!, 4);
        out = null;
        if (beats < 6.4) s.miss('too short', `The voice was gone for ${beatsText(beats)}. Leave the hole open for 8, long enough to miss the voice.`);
        else if (beats > 9.6) s.miss('too long', `The voice was gone for ${beatsText(beats)}. After 8 the room starts to wonder what broke.`);
        else if (Math.abs(off) > limit) s.miss('off the one', `The voice came back ${Math.abs(off).toFixed(1)} beats ${off > 0 ? 'after' : 'before'} the one. Count one, two, three, four, and press on the next one.`);
        else s.good(['', 'Gone, and back on the one.', 'Twice. They are singing.', 'Three times. The room is a choir.'][Math.min(3, s.count + 1)]!);
      },
      tick() {
        if (out === null) stay(s, 0, from);
        const wrong = missing(s, 0).filter((x) => x !== 'vocal');
        if (wrong.length > 0) {
          out = null;
          for (const stem of STEMS) engine.setStem(0, stem, true);
          s.miss('wrong part', `That took out the ${SPOKEN[wrong[0]!] ?? wrong[0]}. Only the voice should go. It is the first pad.`);
          return;
        }
        if (held(engine.now()) > 14) {
          out = null;
          engine.setStem(0, 'vocal', true);
          s.miss('too long', 'More than three bars without the voice. It is back now. Give it another try, 8 beats this time.');
          return;
        }
        s.at(out !== null ? 2 : s.desk.padPage[0] === 'stems' ? 1 : 0);
      },
    };
  },
  *demo(h, s) {
    h.say('The song is four parts. The pads can take each one out.');
    yield* padPage(h, 0, 'stems');
    yield* h.rounds(s, function* () {
      h.say('On the one, the voice goes.');
      yield* h.pressOnLine('1.pad1', 0, 4, 3);
      h.say('One, two, three, four. One, two, three, four.');
      yield* h.pressOnLine('1.pad1', 0, 4, 5);
      h.say('And back.');
      yield* h.beats(0, 5);
    });
  },
};

const borrowVoice: Drill = {
  id: '8.2', level: 8, title: 'Borrow a voice', skills: ['beatmatch', 'flow'], technique: true,
  why: 'One singer, another band. When their beats meet, the room hears a song that never existed.',
  aim: (stars) => `Lay the voice of deck 2 over the beat of deck 1 for ${[0, 16, 32, 32][stars]} beats, never more than 20 ms apart.${stars === 3 ? ' Sync is put away.' : ''}`,
  steps: [
    { text: 'On the Stems page of deck 1, press Vocal to take its voice out.', on: pads(0, 'stems', 1) },
    { text: 'On the Stems page of deck 2, press Acapella.', on: ['2.acapella'] },
    { text: 'Match the tempo of deck 2 and start it on the one.', on: ['2.sync', '2.play'] },
    { text: 'Open the crossfader halfway, and let them stay together.', on: ['crossfader'] },
  ],
  hide: (stars) => (stars === 3 ? ['sync'] : []),
  async play(s) {
    const { engine, judge } = s;
    const need = s.by(16, 32, 32);
    s.aimFor(1, s.by(4, 3, 2));
    s.gauge = offsetGauge(s, 20, () => 1);
    const [bandAt, singerAt] = await duet(s, 'front-row-baraat', 'lift-the-lights', VOICE);
    engine.play(0);
    engine.setCrossfader(0);
    let last = engine.now();
    let held = 0, lost = 0, clash = 0;
    const show = (): void => { const text = held >= 1 ? `${Math.floor(held)} of ${need} beats` : null; if (text !== s.call) { s.call = text; s.changed(); } };
    return {
      act({ deck, name }) { if (deck === 0 && name === 'stop') s.after(0.4, () => engine.play(0)); },
      tick() {
        const beats = ((engine.now() - last) * engine.bpm(0)!) / 60;
        last = engine.now();
        stay(s, 0, bandAt); stay(s, 1, singerAt);
        const [band, singer] = [engine.decks[0].stems, engine.decks[1].stems];
        s.at(band.vocal ? 0 : singer.drums ? 1 : !engine.decks[1].playing ? 2 : 3);
        const heard = judge.last?.decks[0].audible === true && judge.last.decks[1].audible;
        if (heard && band.vocal && singer.vocal) clash += beats; else if (clash > 0) clash = 0; else clash = Math.min(0, clash + beats);
        if (clash > 2) { clash = -8; held = 0; show(); s.miss('two voices', 'Two people singing over each other. Take the voice of deck 1 out first.'); return; }
        const borrowed = heard && !band.vocal && band.drums && singer.vocal && !singer.drums;
        const apart = Math.abs(engine.beatOffsetMs(1) ?? 0);
        if (borrowed && apart <= 20) { held += beats; lost = 0; } else if (held > 0) lost += beats;
        show();
        if (held >= need) { s.good(`${need} beats of a song that did not exist this morning.`); return; }
        if (lost <= 1) return;
        const had = held;
        held = 0; lost = 0;
        show();
        if (borrowed) s.miss('apart', `After ${beatsText(had)} the two were ${Math.round(apart)} ms apart, and the voice stumbled over the drums. Keep them within 20.`);
        else s.miss('let go', `The borrowed voice lasted ${beatsText(had)}. Hold it for ${need}.`);
      },
    };
  },
  *demo(h, s) {
    yield* padPage(h, 0, 'stems');
    h.say('First, the voice of this song takes a break.');
    yield* h.press('1.pad1');
    h.say('From the other song, only the voice.');
    yield* h.press('2.acapella');
    if (s.stars < 3) yield* h.press('2.sync'); else yield* setTempo(h, 1);
    h.say('Start on the phrase, so that the sung lines fall where lines should fall.');
    yield* h.startOn(1, 32, 3);
    if (s.stars === 3) yield* h.tighten(1, 6, 1.5);
    h.say('And open the crossfader.');
    yield* h.move('crossfader', 0.5, 1);
    if (s.stars === 3) yield* h.keep(1, 8, () => s.result !== null); else yield () => s.result !== null;
  },
};

const fireOnTheOne: Drill = {
  id: '8.3', level: 8, title: 'Fire on the one', skills: ['phrasing'],
  why: 'An air horn on the one is a party. An air horn on the two is an accident.',
  aim: (stars) => `The coach calls a sound. Press its pad on the next bar line, within ${ofBeat([1, 1, 0.6, 0.35][stars]!)}. Six hits.`,
  steps: [
    { text: 'Turn the pads of deck 1 to the Sampler page.', on: ['1.padpage', '1.page-sampler'] },
    { text: 'Read the call, count to the end of the bar, press on the one.', on: (s) => (s.call ? pads(0, 'sampler', Number(s.call.slice(4, 5)))(s) : []) },
  ],
  hide: (stars) => (stars === 3 ? ['waves', 'counter'] : []),
  async play(s) {
    const { engine, desk } = s;
    s.aimFor(6, s.by(5, 4, 3));
    await s.put(0, 'glass-garden', { beat: DROP, play: true });
    engine.setCrossfader(0);
    let caller: Caller | null = null;
    const names = SAMPLE_NAMES.map((name, i) => `Pad ${i + 1}: ${desk.sampleNames[i] ?? name}`);
    return {
      act({ deck, name }) { if (deck === 0 && name === 'stop') s.after(0.4, () => engine.play(0)); },
      sample({ slot, time }) { caller?.hit(slot, time); },
      tick() {
        const open = desk.padPage.includes('sampler');
        s.at(open ? 1 : 0);
        // The first call waits until the pads are the right ones.
        if (open) caller ??= new Caller(s, { names, limit: s.by(1, 0.6, 0.35), rest: 1.6, wrong: (hit, called) => `That was ${names[hit]!.slice(7)}, and the call was ${names[called]!.slice(7)}.` });
        caller?.tick();
      },
    };
  },
  *demo(h, s) {
    yield* padPage(h, 0, 'sampler');
    h.say('Eight sounds, eight pads. The call names the pad.');
    while (!s.result) {
      yield () => s.call !== null || s.result !== null;
      if (s.result) return;
      yield* h.pressOnLine(`1.pad${s.call!.slice(4, 5)}`, 0, 4, 2.2);
      yield* h.wait_(0.4);
    }
  },
};

const liveMashup: Drill = {
  id: '8.4', level: 8, title: 'Live mashup', skills: ['phrasing', 'bass'], technique: true,
  why: 'Two songs, eight parts, and your hands decide who plays.',
  aim: (stars) => `Both songs are heard. Make three changes with the Stems pads, each on a bar line within ${ofBeat([1, 1, 0.6, 0.35][stars]!)}, inside 64 beats.`,
  steps: [
    { text: 'Deck 2 runs in step, unheard. Press its Acapella, then open the crossfader halfway.', on: ['2.acapella', 'crossfader'] },
    { text: 'On a bar line, take a part out or bring one back, on either deck. Three times.', on: pads(0, 'stems', 1, 2, 3, 4, 6, 7, 8) },
  ],
  hide: (stars) => (stars === 3 ? ['waves', 'counter'] : []),
  async play(s) {
    const { engine, judge } = s;
    const limit = s.by(1, 0.6, 0.35);
    s.aimFor(3, s.by(4, 3, 2));
    const [bandAt, singerAt] = await duet(s, 'front-row-baraat', 'lift-the-lights', DROP);
    engine.play(0);
    engine.matchBpm(1);
    engine.setCrossfader(0);
    joinIn(s, 1);
    let first: number | null = null;
    let seen = '';
    let pressed: number | null = null;
    const state = (): string => ([0, 1] as DeckId[]).map((d) => missing(s, d).join(' ')).join('|');
    const beats = (): number => (first === null ? 0 : ((engine.now() - first) * engine.bpm(0)!) / 60);
    const over = (): void => { first = null; s.count = 0; };
    return {
      act({ deck, name, time }) { if (name === 'stop') s.after(0.4, () => { if (deck === 0) engine.play(0); else joinIn(s, 1); }); else if (name === 'stem') pressed = time; },
      tick() {
        stay(s, 0, bandAt); stay(s, 1, singerAt);
        const heard = judge.last?.decks[0].audible === true && judge.last.decks[1].audible;
        s.at(heard ? 1 : 0);
        const now = state();
        // One press may move four parts. It is one change.
        if (now !== seen && pressed !== null) {
          const time = pressed;
          seen = now;
          if (heard) {
            const off = wrap(engine.beat(0, time)!, 4);
            if (Math.abs(off) > limit) { s.miss('off the line', `That change came ${Math.abs(off).toFixed(1)} beats ${off > 0 ? 'after' : 'before'} the bar line. Hand ready on beat 4, press on the one.`); return; }
            first ??= time;
            s.good(['', 'One. The song just changed colour.', 'Two. Keep going.', 'Three changes, one new song.'][Math.min(3, s.count + 1)]!);
            if (s.result) return;
          } else if (engine.crossfader < 0.2 || engine.crossfader > 0.8) s.say('Ready. Now open the crossfader so that the room hears both.');
        }
        pressed = null;
        if (first !== null && beats() > 64) { over(); s.miss('too slow', '64 beats went by with fewer than three changes. Something should happen every four bars. The count starts again.'); }
      },
    };
  },
  *demo(h) {
    h.say('Only the voice of deck 2.');
    yield* h.press('2.acapella');
    yield* padPage(h, 0, 'stems');
    h.say('Now the room hears both.');
    yield* h.move('crossfader', 0.5, 1);
    h.say('On the line: Instru out, the instruments. Voice over drums and bass.');
    yield* h.pressOnLine('1.pad4', 0, 4, 6);
    yield* h.beats(0, 6);
    h.say('Drums out. Everybody holds their breath.');
    yield* h.pressOnLine('1.pad2', 0, 4, 4);
    yield* h.beats(0, 6);
    h.say('And all of it back.');
    yield* h.pressOnLine('1.pad8', 0, 4, 2);
    yield* h.beats(0, 6);
  },
};

export const PARTS: Drill[] = [
  { ...dropVocal, practice: { all: false, stems: [0], why: ONE } },
  { ...borrowVoice, practice: { all: false, stems: [0, 1], why: TWO } },
  fireOnTheOne,
  { ...liveMashup, practice: { all: false, stems: [0, 1], why: TWO } },
];
