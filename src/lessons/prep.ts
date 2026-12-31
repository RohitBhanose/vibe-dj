import { beatAt, clamp, shiftGrid, scaleGrid, timeAt, wrap } from '@/shared/music';
import { matches, parseRule } from '@/desk/rules';
import { PREP } from '@/shared/tuning';
import type { DeckId, Grid, Track } from '@/shared/types';
import type { Browser } from '@/desk/desk';
import type { Hands, Script } from './hands';
import { pads } from './pair';
import type { Stage } from './stage';
import type { Drill } from './types';

/** Level 10, "Library prep". The work a DJ does on a quiet afternoon. */

/** Deck gear that has nothing to do with sorting songs makes room for the list. */
const ONLY_SONGS = ['loop', 'effect', 'echoout', 'backspin', 'brake', 'stems', 'stemsfx', 'slicer', 'sampler', 'beatjump', 'looproll', 'savedloops', 'hotcues', 'hotcue', 'slip', 'vinyl', 'keylock', 'curve'] as const;

/** What is wrong with a repaired beatgrid, or null when it is right. */
export function gridFault(truth: Grid, grid: Grid): { code: string; text: string } | null {
  const ratio = grid.bpm / truth.bpm;
  if (Math.abs(grid.bpm - truth.bpm) > PREP.gridBpm) {
    if (Math.abs(ratio - 0.5) < 0.01) return { code: 'tempo', text: 'The grid still counts one beat where the song has two. Press Double.' };
    if (Math.abs(ratio - 2) < 0.02) return { code: 'tempo', text: 'The grid counts two beats where the song has one. Press Halve.' };
    return { code: 'tempo', text: `The grid runs ${Math.abs(grid.bpm - truth.bpm).toFixed(1)} BPM too ${ratio > 1 ? 'fast' : 'slow'}, so the click walks away from the kick. Tap along, or type the number.` };
  }
  const off = wrap(beatAt(truth, timeAt(grid, 0)), truth.beatsPerBar);
  const ms = (off * 60_000) / truth.bpm;
  if (Math.abs(ms) <= PREP.gridMs) return null;
  if (Math.abs(off) > 0.5) return { code: 'one', text: `Beat 1 of your grid sits on beat ${((Math.round(off) % truth.beatsPerBar) + truth.beatsPerBar) % truth.beatsPerBar + 1} of the bar. Find the first kick of the song and press "Beat 1 is here".` };
  return { code: 'one', text: `Beat 1 is ${Math.round(Math.abs(ms))} ms ${ms > 0 ? 'late' : 'early'}. ${PREP.gridMs} would pass. Move it with the small buttons until click and kick are one hit.` };
}

/** Turn the jog wheel of a paused deck until the needle stands there. */
export function* wheelTo(h: Hands, deck: DeckId, time: number): Script {
  const id = `${deck + 1}.jog`;
  yield* h.reach(id);
  const wheel = h.s.controls.get(id);
  h.pressed = true;
  let last = 0;
  yield () => {
    const left = time - h.engine.position(deck);
    if (Math.abs(left) <= 0.002) return true;
    const now = h.engine.now();
    if (now - last < 0.03) return false;
    last = now;
    wheel.turn(clamp(Math.round(left / 0.004), -25, 25));
    return false;
  };
  h.pressed = false;
}

const fixGrid: Drill = {
  id: '10.1', level: 10, title: 'Fix the grid', skills: ['beatmatch', 'phrasing'],
  practice: { all: true, why: 'It plays a practice song, because only there the right answer is known for certain.' },
  why: 'Sync, loops and jumps all trust the beatgrid. When it is wrong, everything you press goes wrong with it.',
  aim: () => `This song has half its tempo and beat 1 in the wrong place. Repair it to within ${PREP.gridBpm} BPM and ${PREP.gridMs} ms, then mark it as checked.`,
  steps: [
    { text: 'Press Play and "Click over the song": one click for every two kicks.', on: ['1.play', 'grid-click'] },
    { text: 'That is half the tempo. Press Double.', on: ['grid-double'] },
    { text: 'Pause. Turn the jog wheel until the centre line stands on the very first kick, then press "Beat 1 is here".', on: (s) => (s.engine.decks[0].playing ? ['1.play'] : ['1.jog', 'grid-one']) },
    { text: 'Play it once more. When click and kick are one hit, press "Mark as checked".', on: ['1.play', 'grid-checked'] },
  ],
  hide: (stars) => (stars === 3 ? ['waves', 'counter'] : []),
  async play(s) {
    const { engine, desk } = s;
    s.aimFor(1, s.by(3, 2, 1));
    await s.put(0, s.by('front-row-baraat', 'last-local', 'lezim-lane'));
    engine.setCrossfader(0);
    const truth = engine.grid(0)!;
    // A beat and a bit away from where it belongs, to either side.
    const slip = (60 / truth.bpm + s.by(0.07, 0.055, 0.04)) * (s.random() < 0.5 ? -1 : 1);
    desk.setGrid(0, shiftGrid(scaleGrid(truth, 0.5), slip));
    desk.checkGrid(0, false);
    desk.openGrid(0);
    s.atEnd(() => desk.closePanel());
    return {
      tick() {
        const grid = engine.grid(0);
        if (!grid) return;
        const fault = gridFault(truth, grid);
        s.at(!fault ? 3 : fault.code === 'one' ? 2 : desk.grid?.metronome ? 1 : 0);
        if (!engine.decks[0].track?.gridChecked) return;
        if (!fault) { s.good('Click and kick are one hit, from the first bar to the last. Sync can trust this song now.'); return; }
        desk.checkGrid(0, false);
        s.miss(fault.code, fault.text);
      },
    };
  },
  *demo(h) {
    const { engine } = h;
    const truth = h.s.library.get(engine.decks[0].track!.id)!.analysis!.grid;
    h.say('Hear how the click only lands on every second kick?');
    yield* h.press('grid-click');
    yield* h.press('1.play');
    yield* h.wait_(3.5);
    h.say('Half the tempo. Double it.');
    yield* h.press('grid-double');
    yield* h.wait_(2.5);
    h.say('Now there are enough clicks, but they fall beside the kick. Stop, and find the first kick with the wheel.');
    yield* h.press('1.play');
    yield* wheelTo(h, 0, timeAt(truth, 0));
    h.say('Exactly here. Beat 1 is here.');
    yield* h.press('grid-one');
    h.say('And listen again.');
    yield* h.press('1.play');
    yield* h.wait_(4);
    h.say('One hit. This grid is right.');
    yield* h.press('grid-checked');
  },
};

/** What 10.2 asks the player to find: always one certain thing, never a matter of liking. */
type Kind = 'title' | 'artist' | 'lowest' | 'highest' | 'range';
interface Wanted {
  kind: Kind;
  /** The request on the card. */
  text: string;
  /** How the browser finds it, for the coach after a miss. */
  tip: string;
  /** The same for the demo: what it says, and what it does to the browser. */
  say: string;
  show: Partial<Browser>;
  ok(t: Track): boolean;
}
const wanted = new WeakMap<Stage, Wanted>();

/** The songs that can be put on a deck. */
const loadable = (s: Stage): Track[] => s.library.shown().filter((t) => t.analysis && !t.missing);
/** A name without capitals and accents. */
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
/** The whole artist line of a song, and every singer or band named in it. */
const artistsOf = (t: Track): string[] => [t.artist, ...t.artist.split(/[,;&/]|\bfeat\b\.?|\bft\b\.?/i)].map(plain);

function wishFor(target: Track, kind: Kind, songs: Track[]): Wanted {
  const typing = 'Type a word or two of it into the search box.';
  if (kind === 'title') {
    // Two songs may carry one title. Either of them is right.
    return { kind, text: `Load "${target.title}"`, tip: typing, say: `Type "${target.title}" into the search box, and it is in front of you.`, show: { search: target.title }, ok: (t) => plain(t.title) === plain(target.title) };
  }
  if (kind === 'artist') {
    return { kind, text: `Load a song by ${target.artist}`, tip: 'Type the artist into the search box.', say: `Type ${target.artist} into the search box to see those songs.`, show: { search: target.artist }, ok: (t) => artistsOf(t).includes(plain(target.artist)) };
  }
  if (kind === 'range') {
    const low = 2 * Math.floor((target.analysis!.grid.bpm - 1) / 2);
    return { kind, text: `Sort by BPM and load one between ${low} and ${low + 4}`, tip: 'Click the BPM column, then read down to those numbers.', say: 'Sort by BPM, and the songs in that range stand together.', show: { search: '', sort: 'bpm', down: false }, ok: (t) => { const b = t.analysis?.grid.bpm; return b !== undefined && b >= low - 0.05 && b <= low + 4.05; } };
  }
  const down = kind === 'highest';
  // Compared as the list writes it, so that two songs that look equal count as equal.
  const end = (down ? Math.max : Math.min)(...songs.map((t) => t.analysis!.grid.bpm)).toFixed(1);
  return {
    kind, text: `Load the song with the ${kind} BPM`, tip: `Empty the search box and click the BPM column until the ${kind} number is on top.`,
    say: down ? 'Click the BPM column twice, and the highest number is on top.' : 'Click the BPM column. The lowest number moves to the top.',
    show: { search: '', sort: 'bpm', down }, ok: (t) => t.analysis?.grid.bpm.toFixed(1) === end,
  };
}

/** The next request. It falls back to a title when the player's songs cannot answer this kind: no artist written down, or all at one tempo. */
function ask(s: Stage, kind: Kind, not: string | null): Wanted {
  const songs = loadable(s);
  const onDecks = s.engine.decks.map((d) => d.track?.id);
  const free = songs.filter((t) => t.id !== not && !onDecks.includes(t.id));
  const pool = free.length > 0 ? free : songs;
  // A request that more than half of the songs answer is no request, and neither is one that only a song on a deck answers.
  const narrow = (w: Wanted): boolean => { const answers = songs.filter((t) => w.ok(t)); return answers.length <= songs.length / 2 && answers.some((t) => pool.includes(t)); };
  const targets = s.shuffle(pool).filter((t) => kind !== 'artist' || t.artist.trim() !== '').slice(0, 12);
  return targets.map((t) => wishFor(t, kind, songs)).find(narrow) ?? wishFor(s.pick(pool), 'title', songs);
}

const findFast: Drill = {
  id: '10.2', level: 10, library: true, title: 'Find it fast', skills: ['flow'],
  why: 'You know which song you want. The search box and the sort buttons put it on a deck in seconds.',
  aim: (stars) => `Five requests name what to find. Get each one onto a deck within ${[0, 25, 15, 10][stars]} seconds.`,
  steps: [
    { text: 'For a title or an artist, type a word or two into the search box. Then load the song.', on: ['search', 'tracks'] },
    { text: 'For a BPM request, click the BPM column. The lowest comes first, and a second click turns the order round.', on: ['sort-bpm', 'tracks'] },
  ],
  hide: () => [...ONLY_SONGS],
  async play(s) {
    const { engine, desk } = s;
    const limit = s.by(25, 15, 10);
    s.aimFor(5, s.by(4, 3, 2));
    if (loadable(s).length === 0) throw new Error('The songs are still being tuned. Try again in a minute.');
    desk.browse({ list: null, search: '', sort: 'title', down: false, selected: null });
    const kinds = s.shuffle(['artist', 'lowest', 'highest', 'range'] as const);
    let round = 0, left = limit, last = engine.now();
    let played: string | null = null;
    let waiting = true;
    const show = (): void => { const w = wanted.get(s); const text = waiting || !w ? null : `${w.text}. ${Math.ceil(left)} s`; if (text !== s.call) { s.call = text; s.changed(); } };
    const next = (): void => {
      // The words of the last search would hide songs that the next request needs.
      desk.browse({ list: null, search: '' });
      const w = ask(s, round === 0 ? 'title' : kinds[(round - 1) % kinds.length]!, played);
      wanted.set(s, w);
      s.at(w.kind === 'title' || w.kind === 'artist' ? 0 : 1);
      round++; left = limit; last = engine.now(); waiting = false; show();
    };
    const later = (): void => { waiting = true; wanted.delete(s); show(); if (!s.result) s.after(1.6, next); };
    s.after(1, next);
    return {
      load({ track }) {
        const w = wanted.get(s);
        if (waiting || !w) return;
        played = track.id;
        if (w.ok(track)) s.good(`${track.title} is right. ${left < limit / 2 ? 'Just in time.' : 'Quick.'}`);
        else s.miss('wrong song', `The request was: ${w.text}. You loaded ${track.title}, at ${track.analysis!.grid.bpm.toFixed(1)} BPM. ${w.tip}`);
        later();
      },
      tick() {
        const now = engine.now();
        // The clock waits while a song is on its way to the deck.
        if (!waiting && !desk.busy) left -= now - last;
        last = now;
        if (!waiting && left <= 0) { const w = wanted.get(s)!; const answer = loadable(s).find((t) => w.ok(t)); s.miss('too slow', `Time is up. ${answer?.title ?? 'A song'} was an answer. ${w.tip}`); later(); return; }
        show();
      },
    };
  },
  *demo(h, s) {
    while (!s.result) {
      yield () => wanted.has(s) || s.result !== null;
      const w = wanted.get(s);
      if (!w) return;
      h.say(w.say);
      yield* h.reach(w.kind === 'title' || w.kind === 'artist' ? 'search' : 'sort-bpm');
      s.desk.browse(w.show);
      yield* h.wait_(0.4);
      const song = loadable(s).find((t) => w.ok(t))!;
      yield* h.loadId(s.engine.decks[0].track ? 1 : 0, song.id);
      yield () => !wanted.has(s) || s.result !== null;
    }
  },
};

/** A rule that fits a few of the songs in the list, whatever the player collects. */
const aRule = (songs: Track[], around: number): string => {
  const bpms = songs.flatMap((t) => t.analysis?.grid.bpm ?? []).sort((a, b) => a - b);
  const middle = Math.round(bpms[Math.floor(bpms.length / 2)] ?? 120);
  return `bpm ${middle - around}-${middle + around}`;
};

const crate: Drill = {
  id: '10.3', level: 10, library: true, title: 'Build a crate', skills: ['flow'],
  why: 'A list holds the songs you choose. A filter folder fills itself from a rule. Both save searching later.',
  aim: (stars) => `Make a list of 4 songs you choose, note the energy of 3, and make one filter folder. You have ${['', '6 minutes', '3 minutes', '2 minutes'][stars]}.`,
  steps: [
    { text: 'Press New list and give it a name.', on: ['list-add'] },
    { text: 'Put 4 songs you choose in it. Drag each onto the list name, or select it and use "Add to list".', on: ['tracks', 'add-to-list'] },
    { text: 'Energy is your own note on a song, 1 to 5. Select a song of the list and click the bars. Do 3.', on: ['energy'] },
    { text: 'Press New filter folder and write a rule, such as: bpm 118-122. Songs that match appear by themselves.', on: ['filter-add'] },
  ],
  hide: () => [...ONLY_SONGS],
  play(s) {
    const { library, engine, desk } = s;
    const limit = s.by(360, 180, 120);
    s.aimFor(4, Infinity);
    desk.browse({ list: null, search: '', sort: 'title', down: false, selected: null });
    const before = new Set(library.lists.map((l) => l.id));
    if (s.showing) {
      // The demo leaves the player's collection as it was.
      const lists = [...library.lists];
      const energies = [...library.tracks.values()].map((t) => [t.id, t.energy] as const);
      s.atEnd(() => { void library.saveLists(lists); for (const [id, energy] of energies) if (library.get(id)?.energy !== energy) library.update(id, { energy }); desk.browse({ list: null }); });
    }
    const begun = engine.now();
    let told = '';
    const tell = (text: string): void => { if (told !== text) { told = text; s.say(text, 'warn'); } };
    return Promise.resolve({
      tick() {
        const mine = library.lists.filter((l) => !before.has(l.id));
        const lists = mine.filter((l) => l.kind === 'list').sort((a, b) => b.trackIds.length - a.trackIds.length);
        const songs = (lists[0]?.trackIds ?? []).flatMap((id) => library.get(id) ?? []);
        const rated = songs.filter((t) => t.energy !== null).length;
        const folders = mine.filter((l) => l.kind === 'filter');
        const full = folders.some((l) => { const rule = parseRule(l.rule); return !('error' in rule) && library.shown().some((t) => matches(rule, t)); });
        const have = [lists.length > 0, songs.length >= 4, rated >= 3, full];
        const done = have.filter(Boolean).length;
        if (done !== s.count) { s.count = done; s.changed(); }
        s.at(Math.max(0, have.indexOf(false)));
        if (done === 4) { s.pass('One list, three energy notes, and a folder that fills itself. It is all saved in your collection.'); return; }
        if (folders.length > 0 && !full) tell(`No song matches the rule of ${folders[folders.length - 1]!.name}. Try this one: ${aRule(library.shown(), 5)}`);
        const left = limit - (engine.now() - begun);
        const call = `${Math.floor(Math.max(0, left) / 60)}:${String(Math.floor(Math.max(0, left)) % 60).padStart(2, '0')} left`;
        if (call !== s.call) { s.call = call; s.changed(); }
        if (left > 0) return;
        if (!have[0]) s.fail('no list', 'Time is up, and there is no list yet. New list is on the left, under your lists.');
        else if (!have[1]) s.fail('short list', `Time is up. ${lists[0]!.name} holds ${songs.length === 1 ? '1 song' : `${songs.length} songs`}, and 4 were asked for.`);
        else if (!have[2]) s.fail('no energy', `Time is up. ${rated === 0 ? 'No song in your list has' : `Only ${rated} of your songs ${rated === 1 ? 'has' : 'have'}`} an energy level. Click the five bars in the details.`);
        else s.fail('no folder', folders.length > 0 ? 'Time is up. Your folder is there, but no song matches its rule.' : 'Time is up. The filter folder is missing. Its rule can be as short as: bpm 118-122');
      },
    });
  },
  *demo(h, s) {
    const { library, desk } = s;
    h.say('New list makes an empty one. Give it a name you will recognise.');
    yield* h.reach('list-add');
    const list = library.addList('My list', 'list');
    yield* h.wait_(0.8);
    const songs = library.view(library.ownOnly ? null : 'practice', '', 'title', false).slice(0, 4);
    h.say('Any four songs. Select one, then use "Add to list".');
    for (const song of songs) { yield* h.reach('tracks'); desk.browse({ selected: song.id }); yield* h.wait_(0.35); yield* h.reach('add-to-list'); library.addToList(list.id, [song.id]); yield* h.wait_(0.35); }
    desk.browse({ list: list.id });
    h.say('Energy is your own note. Click a bar to set it, and click it again to clear it.');
    for (const [i, song] of songs.slice(0, 3).entries()) { desk.browse({ selected: song.id }); yield* h.reach('energy'); yield* h.wait_(0.5); library.update(song.id, { energy: [3, 5, 2][i]! }); yield* h.reach('tracks'); }
    h.say('A filter folder holds a rule, not songs. New songs that match appear in it by themselves.');
    yield* h.reach('filter-add');
    yield* h.wait_(0.6);
    const rule = aRule(library.shown(), 2);
    library.addList(rule, 'filter', rule);
    yield* h.wait_(0.5);
  },
};

/** The player's own songs that are ready for a night: the grid is checked and two cues or more are set. */
export const prepped = (t: Track): boolean => t.gridChecked && t.hotCues.filter(Boolean).length >= 2;

const prepOwn: Drill = {
  id: '10.4', level: 10, library: true, title: 'Prep your own', skills: ['flow'],
  why: 'A song is ready when its grid is right and its cues are set. An hour at home beats any trick.',
  aim: (stars) => `Get ${[0, 5, 15, 40][stars]} of your own songs ready: a beatgrid you have checked, and at least 2 hot cues in each. What you did before counts.`,
  steps: [
    { text: 'Press Add songs and choose files or a folder.', on: ['songs-add'] },
    { text: 'Load one of your songs, press Edit beatgrid, and listen with the click. Repair what is wrong and mark it as checked.', on: ['tracks', 'grid-open', 'grid-click', 'grid-checked'] },
    { text: 'Set 2 hot cues: the first beat you would mix in on, and the place where you want to leave.', on: (s) => pads(s.focus ?? 0, 'hotcues', 1, 2)(s) },
  ],
  hide: () => ONLY_SONGS.filter((g) => g !== 'hotcue' && g !== 'hotcues' && g !== 'loop' && g !== 'beatjump'),
  play(s) {
    const { library, engine, desk } = s;
    const need = s.by(5, 15, 40);
    s.endless = false;
    s.aimFor(1, Infinity);
    s.choices = ['Count my songs'];
    const own = (): Track[] => [...library.tracks.values()].filter((t) => !t.source.startsWith('practice:'));
    if (own().length > 0) desk.browse({ list: 'mine', search: '' });
    return Promise.resolve({
      tick() {
        const all = own();
        const done = all.filter(prepped).length;
        const call = `${done} of ${need} ready`;
        if (call !== s.call) { s.call = call; s.changed(); }
        if (done >= need) { s.pass(`${done} songs of your own, ready for any night. The next one takes you two minutes.`); return; }
        const deck = ([desk.activeDeck, 1 - desk.activeDeck] as DeckId[]).find((d) => { const { track } = engine.decks[d]; return track && !track.source.startsWith('practice:'); });
        s.focus = deck ?? null;
        s.at(all.length === 0 ? 0 : deck !== undefined && engine.decks[deck].track!.gridChecked ? 2 : 1);
      },
      choose() {
        const all = own();
        const done = all.filter(prepped).length;
        if (all.length === 0) { s.fail('no songs', 'There are no songs of your own here yet. Press Add songs. MP3, WAV, FLAC and M4A files work. Without any, "Open every level" in the settings lets you go on.'); return; }
        const open = all.filter((t) => !prepped(t));
        const next = open.find((t) => t.gridChecked || t.hotCues.some(Boolean)) ?? open[0];
        const left = `${done} of ${need} are ready.`;
        if (!next) s.fail('too few songs', `${left} Every song you have is done, so add ${need - done} more.`);
        else if (!next.gridChecked) s.fail('grid unchecked', `${left} Next is ${next.title}: listen to its beatgrid and mark it as checked. Nothing you did is lost.`);
        else s.fail('too few cues', `${left} ${next.title} has ${next.hotCues.filter(Boolean).length === 1 ? 'one hot cue' : 'no hot cues'} and needs 2. Nothing you did is lost.`);
      },
    });
  },
};

export const PREP_DRILLS: Drill[] = [fixGrid, findFast, crate, prepOwn];
