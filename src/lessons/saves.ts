import { orderOf, PARTS, PART_NAMES, type Part } from '@/desk/plan';
import type { Gear } from '@/desk/gear';
import { inSeconds, tempoGap, timeAt } from '@/shared/music';
import { AUDIO, SAVES } from '@/shared/tuning';
import { other, type DeckId } from '@/shared/types';
import { ready } from './bedroom';
import { Chaos, type Fault } from './chaos';
import { handBlend } from './ears';
import type { Hands, Script } from './hands';
import { mixes } from './mixes';
import { closeSide, syncOn } from './moves';
import { at, onNew, onOld } from './pair';
import type { Stage } from './stage';
import type { Drill } from './types';

/** Level 12, "Set and saves". Planning a night, and rescuing it. */

/** The last beat of a song that is worth playing. */
const lastBeat = (s: Stage, deck: DeckId): number => { const grid = s.engine.grid(deck)!; return Math.floor(((s.engine.decks[deck].track!.duration - timeAt(grid, 0)) * grid.bpm) / 60); };
/** The bar line that lies about so many seconds before the end. */
const before = (s: Stage, deck: DeckId, seconds: number): number => Math.floor((lastBeat(s, deck) - (seconds * s.engine.grid(deck)!.bpm) / 60) / 4) * 4;

const tenSeconds: Drill = {
  id: '12.1', level: 12, title: 'Ten seconds left', skills: ['flow'], technique: true,
  why: 'It happens to everybody: the song is ending and the other deck is empty. There is one button that stops the clock.',
  aim: (stars) => `Ten seconds left and nothing loaded. Get the next song in with no more than half a second of silence.${['', '', ' Twice.', ' Three times.'][stars]}`,
  steps: [
    { text: 'Loop the song that is ending. Four beats are enough, and the clock stops.', on: onOld('loop') },
    { text: 'Now breathe. Pick a song and load it.', on: (s) => ['tracks', ...onNew('load')(s)] },
    { text: 'Start it on the one and slide across.', on: (s) => [...onNew('sync', 'play')(s), 'crossfader'] },
  ],
  async play(s) {
    const { engine, judge, desk } = s;
    const patience = s.by(90, 60, 45);
    s.endless = false;
    s.aimFor(s.by(1, 2, 3), s.by(3, 2, 1));
    let begun = 0;
    let resting = false;
    const songs = s.shuffle(['front-row-baraat', 'glass-garden', 'lift-the-lights', 'last-local']);
    let used = 0;
    /** The room hears one song that is nearly over, and the other deck is empty. */
    const fresh = async (): Promise<void> => {
      judge.reset();
      engine.eject(1); engine.resetDeck(1);
      engine.setCrossfader(0);
      const slug = songs[used++ % songs.length]!;
      await s.put(0, slug);
      engine.seek(0, timeAt(engine.grid(0)!, before(s, 0, SAVES.secondsLeft)));
      engine.play(0);
      begin();
    };
    const begin = (): void => { resting = false; begun = engine.now(); desk.browse({ list: null, search: '' }); s.at(0); s.say('Ten seconds, and the other deck is empty.', 'warn'); };
    const again = (): void => { resting = true; s.call = null; if (!s.result) s.after(2, () => { void fresh().catch(() => { s.fail('song', 'The next song could not be loaded. Try the drill again.'); }); }); };
    await fresh();
    return {
      tick() {
        if (resting) return;
        const { room } = s;
        const deck = engine.decks[room];
        const left = Math.max(0, deck.track ? (deck.track.duration - engine.position(room)) / engine.rate(room) : 0);
        const call = judge.running ? 'Slide across' : deck.loop ? 'Looping' : `${Math.ceil(left)} s left`;
        if (call !== s.call) { s.call = call; s.changed(); }
        const next = engine.decks[other(room)];
        s.at(next.track ? 2 : deck.loop ? 1 : 0);
        if (judge.silence() > 4) { s.miss('gap', 'The song ran out, and the room stood still. First the loop, then everything else.'); again(); } else if (engine.now() - begun > patience) { s.miss('stuck', `The loop has been turning for ${patience} seconds. It buys you time, not the whole night. Bring the next song in.`); again(); }
      },
      transition(t) {
        if (resting) return;
        const hole = t.measures.silence;
        if (hole > SAVES.gapSeconds) { s.miss('gap', `${hole.toFixed(1)} seconds of silence. Loop first, load second, and you will never need to hurry.`); again(); return; }
        s.good(hole > 0 ? 'Half a breath, no more. Saved.' : 'Not one second of silence. Nobody will ever know.');
        if (s.result) return;
        resting = true;
        s.call = null;
        // The new song has the same problem in a moment.
        s.after(Math.max(3, engine.decks[t.from].tailUntil - engine.now()), () => {
          const old = other(t.to);
          engine.eject(old); engine.resetDeck(old);
          engine.beatjump(t.to, Math.round((before(s, t.to, SAVES.secondsLeft) - engine.beat(t.to)!) / 4) * 4);
          begin();
        });
      },
    };
  },
  *demo(h, s) {
    while (!s.result) {
      yield () => (s.call !== null && s.call.endsWith('left')) || s.result !== null;
      if (s.result) return;
      const from = s.room, to = other(from);
      h.say('Loop first. The clock stops.');
      yield* h.press(at(from, 'loop'));
      h.say('Now there is time to choose.');
      const on = h.engine.decks[from].track!.id;
      yield* h.load(to, ['glass-garden', 'lift-the-lights', 'last-local'].find((x) => s.songFor(x, to) !== on)!);
      yield* syncOn(h, to);
      yield* h.pressOnLine(at(to, 'play'), from, 4, 2, AUDIO.startLead);
      h.say('And across, as if it had been planned.');
      yield* h.move('crossfader', 0.5, 1);
      yield* h.beats(to, 6);
      yield* h.move('crossfader', h.side(to), 1.2);
      yield* h.wait_(1);
    }
  },
};

const DARK: Gear[] = ['waves', 'counter', 'bpm'];

const lightsOut: Drill = {
  id: '12.2', level: 12, title: 'Lights out', skills: ['beatmatch', 'tempo'], technique: true,
  why: 'Screens freeze. Lights fail. Your ears were there first, and they will be there last.',
  aim: (stars) => `${stars === 3 ? 'Waveforms, BPM and Sync are gone from the start.' : 'After a few seconds the waveforms, BPM and Sync vanish.'} Make two blends of 8 beats or more, each worth ${SAVES.darkPoints} for beatmatching.`,
  steps: [
    { text: 'Preview the next song. Move its tempo slider until both kicks run side by side.', on: onNew('pfl', 'pitch', 'play') },
    { text: 'Close the last gap with the jog wheel, then open the crossfader.', on: (s) => [...onNew('jog')(s), 'crossfader'] },
  ],
  hide: (stars) => (stars === 3 ? [...DARK, 'sync'] : ['sync']),
  async play(s) {
    const { engine, desk, judge } = s;
    const plan = await mixes(s, {
      songs: ['front-row-baraat', 'glass-garden', 'last-local', 'lift-the-lights'], goal: 2, allowed: s.by(4, 3, 2),
      tick() { s.at(engine.decks[other(s.room)].playing || judge.running ? 1 : 0); },
      check(t) {
        if (t.scores.beatmatch === null || t.measures.overlapBeats < 8) return { code: 'no blend', text: 'That was a cut. In the dark too, let both songs play together for 8 beats or more.' };
        if (t.scores.beatmatch >= SAVES.darkPoints) return null;
        const ms = Math.round(t.measures.offsetMs ?? 0);
        return { code: 'apart', text: `The two kicks were ${ms} ms apart, worth ${Math.round(t.scores.beatmatch)} points. Take longer in your preview ear before the room hears it.` };
      },
      good: (t) => `Blind, and ${Math.round(t.scores.beatmatch!)} points for beatmatching.`,
    });
    if (s.stars < 3) s.after(6, () => { for (const gear of DARK) desk.hidden.add(gear); desk.changed(); s.say('Lights out. From here on it is only you and the music.', 'warn'); });
    return plan;
  },
  *demo(h, s) {
    while (!s.result) {
      h.say('Preview, tempo, start. The eyes have nothing to do.');
      yield ready(h);
      const to = other(s.room);
      if (!h.engine.decks[to].pfl) yield* h.press(at(to, 'pfl'));
      yield* handBlend(h, 14);
    }
  },
};

/** A plan that covers a whole night. */
const planned = (s: Stage): string[] => { const { plan } = s.desk.settings; const order = orderOf(plan); return order.length >= SAVES.planSongs && PARTS.every((p) => plan[p].length > 0) ? order : []; };

const planAndPace: Drill = {
  id: '12.3', level: 12, title: 'Plan and pace', skills: ['flow'], library: true, songs: SAVES.planSongs,
  why: 'A night is a story. It opens, it grows, it peaks, and somebody has to bring people home.',
  aim: (stars) => `Plan ${SAVES.planSongs} songs: an opening, a rise, a peak and a close. Then play them in that order, ${[0, 16, 32, 32][stars]} beats or more of each.${stars === 3 ? ' No detours.' : ''}`,
  steps: [
    { text: 'Press Plan. Select a song and add it to a part of the night, two for each part.', on: (s) => (s.desk.planOpen ? ['tracks', ...PARTS.filter((p) => s.desk.settings.plan[p].length < 2).slice(0, 1).map((p) => `plan-${p}`)] : ['plan-open']) },
    { text: 'Play the first song of the plan.', on: ['plan', '1.load', '1.play'] },
    { text: 'Go down the plan, song by song. Any kind of mix will do.', on: (s) => ['plan', ...onNew('load', 'play')(s), 'crossfader'] },
  ],
  play(s) {
    const { engine, judge, desk } = s;
    const pace = s.by(16, 32, 32);
    s.aimFor(SAVES.planSongs, s.by(2, 1, 0));
    s.endless = true;
    if (s.showing) { const { plan } = desk.settings; s.atEnd(() => { desk.setPlan(plan); desk.planOpen = false; }); }
    if (s.library.filledUp) s.say(s.library.filledUp);
    let order: string[] = [];
    let place = -1;
    let since = 0;
    let warned = 0;
    const idOn = (deck: DeckId): string => engine.decks[deck].track?.id ?? '';
    /** The next song is heard. Was it the one he wrote down? */
    const arrive = (id: string): void => {
      since = engine.now();
      const right = order[place + 1] === id;
      const found = order.indexOf(id);
      // A detour does not break the plan. It goes on from wherever he is now.
      if (found > place) { place = found; s.count = Math.min(s.goal, s.count + 1); }
      if (!right) { s.miss('off plan', found < 0 ? 'That song is not in your plan. A plan only helps when you trust it.' : 'Your plan had another song in this place. Go down the list, one by one.'); if (s.result) return; }
      if (place === order.length - 1 && s.count < s.goal - s.allowed) { s.fail('off plan', `That was the last song of the plan, and only ${s.count} of its songs were heard. Go down the list, one by one.`); return; }
      if (place === order.length - 1 || s.count >= s.goal) s.pass(s.misses === 0 ? 'Eight songs, exactly as you wrote them down. That is a set.' : 'Eight songs from opening to close. That is a set.');
      else { const part = PARTS.find((p) => desk.settings.plan[p].includes(id)); s.say(part ? `${PART_NAMES[part].name}, song ${place + 1} of ${order.length}.` : 'On to the next one.', right ? 'good' : 'info'); }
    };
    return Promise.resolve({
      tick() {
        const plan = planned(s);
        const count = orderOf(desk.settings.plan).length;
        const heard = judge.current !== null && engine.level(judge.current) > 0.06;
        if (place < 0) {
          s.at(plan.length > 0 ? 1 : 0);
          const call = plan.length > 0 ? 'The plan stands' : `${count} of ${SAVES.planSongs} songs planned`;
          if (call !== s.call) { s.call = call; s.changed(); }
          if (!heard) { warned = 0; return; }
          if (plan.length > 0) { order = plan; s.call = null; arrive(idOn(judge.current!)); return; }
          warned ||= engine.now();
          if (engine.now() - warned < 4) return;
          for (const d of [0, 1] as DeckId[]) engine.pause(d);
          const empty = PARTS.filter((p) => desk.settings.plan[p].length === 0).map((p) => PART_NAMES[p].name.toLowerCase());
          s.miss('no plan', count < SAVES.planSongs ? `The music is running, and the plan holds ${count} of ${SAVES.planSongs} songs. Plan first, play second.` : `The plan has no ${empty[0]} yet. Every part of the night needs a song.`);
          return;
        }
        s.at(2);
      },
      transition(t) {
        if (place < 0) return;
        const beats = ((t.start - since) * engine.bpm(t.to)!) / 60;
        if (beats < pace) { s.miss('rushed', `That song had ${Math.round(beats)} beats before the next one came. Give each of them ${pace}, so that people can fall for it.`); if (s.result) return; }
        arrive(t.toTrack ?? idOn(t.to));
      },
    });
  },
  *demo(h, s) {
    const { desk, library } = s;
    h.say('Slow songs open, the big ones wait. Eight songs, four parts.');
    if (!desk.planOpen) yield* h.press('plan-open');
    const own = library.preferOwn ? library.usable : [];
    const fill = library.view('practice', '', 'bpm', false);
    const all = [...own, ...(own.length < SAVES.planSongs ? fill.slice(0, own.length === 0 ? undefined : SAVES.planSongs - own.length) : [])].toSorted((a, b) => a.analysis!.grid.bpm - b.analysis!.grid.bpm);
    // Eight of them, evenly from slow to fast.
    const songs = Array.from({ length: SAVES.planSongs }, (_, i) => all[Math.round((i * (all.length - 1)) / (SAVES.planSongs - 1))]!);
    // Up to the peak by tempo, and a slower pair to say good night.
    const story: Record<Part, number[]> = { opening: [0, 1], rise: [3, 4], peak: [6, 7], close: [5, 2] };
    for (const part of PARTS) for (const i of story[part]) {
      yield* h.reach('tracks');
      desk.browse({ selected: songs[i]!.id });
      yield* h.wait_(0.3);
      yield* h.press(`plan-${part}`);
    }
    const order = orderOf(desk.settings.plan);
    h.say('And now the plan does the thinking.');
    yield* h.loadId(0, order[0]!);
    yield* h.move('crossfader', 0, 0.3);
    yield* h.press('1.play');
    for (const id of order.slice(1)) {
      const from = s.room, to = other(from);
      yield* h.loadId(to, id);
      yield* closeSide(h, from);
      yield* syncOn(h, to);
      yield* h.wait_((s.by(18, 34, 34) * 60) / 88 - 6);
      yield* h.startOn(to, 8, 3);
      yield* h.move('crossfader', 0.5, 1);
      yield* h.beats(from, 6);
      yield* h.move('crossfader', h.side(to), 1.2);
      yield* h.wait_(1);
    }
  },
};

/** What a hand does to put a fault right. */
export function* repair(h: Hands, f: Fault): Script {
  const { engine, s } = h;
  switch (f.name) {
    case 'eject': case 'wrong song': {
      const avoid = [engine.decks[0].track?.id, engine.decks[1].track?.id];
      // Under pressure, the nearest tempo is the safest song.
      const bpm = engine.bpm(other(f.deck)) ?? 120;
      const song = s.library.shown().filter((t) => t.analysis?.grid.beatsPerBar === 4 && !avoid.includes(t.id))
        .sort((a, b) => tempoGap(a.analysis!.grid.bpm, bpm) - tempoGap(b.analysis!.grid.bpm, bpm))[0]!;
      yield () => !s.desk.busy;
      yield* h.loadId(f.deck, song.id);
      return;
    }
    // The slider is still moving by itself. Wait until it stops.
    case 'filter': yield* h.wait_(1.2); yield* h.move(f.fix[0]!, 0.5, 0.3); return;
    case 'tempo': yield* h.move(f.fix[0]!, f.back!, 0.8); return;
    case 'bass': yield* h.move(f.fix[0]!, 0.5, 0.2); return;
    case 'preview': yield* h.move(f.fix[0]!, 0.8, 0.3); return;
    case 'loop': case 'echo': yield* h.press(f.fix[0]!);
  }
}

const fiveFaults: Drill = {
  id: '12.4', level: 12, title: 'Five faults', skills: ['flow'], technique: true,
  why: 'Something always breaks. The crowd only notices when you do.',
  aim: (stars) => `Five things go wrong while the music plays. Put each one right within 8 bars. ${['', 'The coach tells you what broke.', 'The coach only says that something broke.', 'Nobody tells you anything.'][stars]}`,
  steps: [{ text: 'Keep the music running. When something sounds or looks wrong, find what has moved, and move it back.', on: (s) => faults.get(s)?.current?.fix ?? ['crossfader'] }],
  async play(s) {
    const { engine, judge, desk } = s;
    s.aimFor(5, s.by(3, 2, 1));
    const songs = s.shuffle(['front-row-baraat', 'glass-garden', 'lift-the-lights', 'last-local', 'lezim-lane', 'dil-on-the-line']);
    let used = 2;
    await s.put(0, songs[0]!, { beat: 32, play: true });
    await s.put(1, songs[1]!);
    engine.setCrossfader(0);
    const chaos = new Chaos(s.booth, {
      strike(f) {
        if (s.stars === 1) { s.call = f.what; s.say(`${f.what} ${f.how}`, 'warn'); } else if (s.stars === 2) { s.call = 'Something broke'; s.say('Something just went wrong. Listen, and look.', 'warn'); }
        s.changed();
      },
      saved(f, seconds) { s.call = null; s.good(`Saved after ${inSeconds(seconds)}. ${s.stars === 1 ? '' : f.what}`.trim()); },
      lost(f) { s.call = null; s.miss('not found', `Eight bars went by. ${f.what} ${f.how}`); },
    }, s.random, SAVES.faultPause);
    faults.set(s, chaos);
    s.atEnd(() => chaos.end());
    let done: DeckId | null = null;
    return {
      act({ deck, name }) { if (name === 'stop' && deck === s.room && !judge.running) s.after(1.5, () => { if (!engine.decks[0].playing && !engine.decks[1].playing) engine.play(deck); }); },
      transition(t) { done = t.from; },
      tick() {
        chaos.tick();
        if (s.result || chaos.current || done === null || desk.busy || s.changing || engine.now() < engine.decks[done].tailUntil) return;
        // He mixed. The next song lies ready again.
        const deck = done;
        done = null;
        s.changing = true;
        void s.put(deck, songs[used++ % songs.length]!).catch(() => { s.fail('song', 'The next song could not be loaded. Try the drill again.'); }).finally(() => { s.changing = false; });
      },
    };
  },
  *demo(h, s) {
    h.say('The music runs. Now wait for it.');
    while (!s.result) {
      yield () => Boolean(faults.get(s)?.current) || s.result !== null;
      const f = faults.get(s)?.current;
      if (!f) return;
      h.say(`${f.what} ${f.how}`);
      yield* h.wait_(1);
      yield* repair(h, f);
      yield () => faults.get(s)?.current !== f || s.result !== null;
    }
  },
};
const faults = new WeakMap<Stage, Chaos>();

export const SAVES_DRILLS: Drill[] = [tenSeconds, lightsOut, planAndPace, fiveFaults];
