import { describe, expect, test } from 'vitest';
import { unfit } from '@/desk/library';
import { Cast, practiceNote, toSplit } from '@/lessons/cast';
import { DRILLS } from '@/lessons/curriculum';
import { SHOWING } from '@/lessons/hands';
import { OWN } from '@/shared/tuning';
import type { StarLevel, Track } from '@/shared/types';
import { makeBench } from '../unit/bench';
import { COLLECTION, song, sung } from './collection';
import { expectPass, playDrill } from './rig';

const shown = DRILLS.filter((d) => d.demo);
const played = async (id: string, stars: StarLevel, own: Track[], voices = sung([]), seed = 100 + stars): Promise<Set<string>> => {
  const on = new Set<string>();
  expectPass(await playDrill(id, stars, undefined, SHOWING, { showing: true, own, voices, seed, look: (s) => { for (const d of s.engine.decks) if (d.track) on.add(d.track.id); } }));
  return on;
};

describe('his own songs in the drills', () => {
  test.each(shown.flatMap((d) => ([1, 2, 3] as StarLevel[]).map((stars) => [d.id, stars] as const)))('%s at %i stars can be played with his own songs, and only with them', async (id, stars) => {
    const on = await played(id, stars, COLLECTION);
    const drill = DRILLS.find((d) => d.id === id)!;
    const practice = [...on].filter((t) => t.startsWith('practice-')).length;
    if (drill.practice?.all) expect(practice).toBe(on.size);
    // Without stems, each deck whose voice matters plays a practice song.
    else expect(practice, [...on].join()).toBe(drill.practice?.stems?.length ?? 0);
  });

  test.each(shown.flatMap((d) => ([1, 2, 3] as StarLevel[]).map((stars) => [d.id, stars] as const)))('%s at %i stars can be played with songs of his that have stems', async (id, stars) => {
    const on = await played(id, stars, COLLECTION, sung(COLLECTION));
    const practice = [...on].filter((t) => t.startsWith('practice-')).length;
    expect(practice, [...on].join()).toBe(DRILLS.find((d) => d.id === id)!.practice?.all ? on.size : 0);
  });

  test('only ten of the 49 drills need a practice song, none of them before level 6, and each says why', () => {
    const need = DRILLS.filter((d) => d.practice);
    expect(Math.min(...need.map((d) => d.level))).toBe(6);
    for (const d of need) expect(d.practice!.why).toMatch(/because/);
    expect(need.map((d) => d.id)).toMatchInlineSnapshot(`
      [
        "6.5",
        "8.1",
        "8.2",
        "8.4",
        "9.1",
        "9.2",
        "9.3",
        "9.4",
        "9.5",
        "10.1",
      ]
    `);
  });

  test.each(shown.map((d) => d.id))('%s can be played with four songs that do not fit together, and with five that are all alike', async (id) => {
    // Level 8 can only take his songs once they have stems.
    const run = (songs: Track[]): Promise<Set<string>> => played(id, 2, songs, sung(id.startsWith('8.') ? songs : []));
    const mixed = await run([88, 105, 126, 174].map((bpm, i) => song(i, bpm, -9 - i * 2, 200)));
    const alike = await run([126, 126, 127, 128, 128].map((bpm, i) => song(i, bpm, -7 - i, 200)));
    // 10.3 never puts a song on a deck.
    if (id === '10.3' || DRILLS.find((d) => d.id === id)!.practice?.all) return;
    for (const on of [mixed, alike]) expect([...on].some((t) => t.startsWith('own-')), [...on].join()).toBe(true);
  });

  test('a jump takes one of his slow songs and one of his fast ones', async () => {
    const bpms = [...await played('7.4', 2, COLLECTION)].map((id) => COLLECTION.find((t) => t.id === id)!.analysis!.grid.bpm).sort((a, b) => a - b);
    expect(bpms).toHaveLength(2);
    expect(bpms[1]! / bpms[0]!).toBeGreaterThan(1.2);
  });

  test('a drill that needs voices plays practice songs until enough of his own have stems, and says how to get there', async () => {
    const one = sung(COLLECTION.slice(0, 1));
    for (const id of ['8.2', '8.4']) expect([...await played(id, 2, COLLECTION, one)].every((t) => t.startsWith('practice-')), id).toBe(true);
    for (const id of ['8.1', '9.1', '6.5']) expect([...await played(id, 2, COLLECTION, one)], id).toContain('own-0');
    const note = (id: string, voices: typeof one): string | undefined => practiceNote(DRILLS.find((d) => d.id === id)!, makeBench(COLLECTION, voices).library);
    expect(note('8.2', one)).toBe('It plays practice songs because fewer than two of your own have stems.');
    expect([note('8.1', one), note('8.2', sung(COLLECTION.slice(0, 2)))]).toEqual([undefined, undefined]);
    for (const id of ['6.5', '8.1', '9.1']) expect(note(id, sung([])), id).toBe('It plays a practice song because none of your own has stems yet.');
    for (const d of DRILLS) if (d.practice) expect(d.practice.why.split(' ').length, d.id).toBeLessThanOrEqual(25);
  });

  test('one press on the card takes the right songs apart, and with them the drill plays his own', async () => {
    const bpm = (id: string): number => COLLECTION.find((t) => t.id === id)!.analysis!.grid.bpm;
    const { library } = makeBench(COLLECTION);
    const drill = (id: string) => DRILLS.find((d) => d.id === id)!;
    const none = { deckSongs: [null, null] as [null, null], songsFrom: null };
    // Two of them have to run together, so they are close in tempo.
    const four = toSplit(drill('8.2'), library, none);
    expect(four).toHaveLength(OWN.split);
    expect(Math.max(...four.map(bpm)) / Math.min(...four.map(bpm)) - 1).toBeLessThan(OWN.mix);
    const on = await played('8.2', 1, COLLECTION, sung(COLLECTION.filter((t) => four.includes(t.id))));
    expect([...on].every((id) => four.includes(id)), [...on].join()).toBe(true);
    // What he put on the decks himself goes first, then his list.
    expect(toSplit(drill('8.2'), library, { ...none, deckSongs: ['own-3', 'own-17'] })).toEqual(['own-3', 'own-17']);
    expect(toSplit(drill('8.1'), library, { ...none, deckSongs: ['own-3', 'own-17'] })).toEqual(['own-3']);
    library.lists = [{ id: 'mine-1', name: 'Party', kind: 'list', trackIds: ['own-5', 'own-9', 'practice-last-local'], rule: '' }];
    expect(toSplit(drill('8.2'), library, { ...none, songsFrom: 'mine-1' })).toEqual(['own-5', 'own-9']);
    // Nothing is left to do for drills without stems, and once enough of his songs have them.
    expect(toSplit(drill('3.1'), library, none)).toEqual([]);
    expect(toSplit(drill('8.2'), makeBench(COLLECTION, sung(COLLECTION.slice(0, 2))).library, none)).toEqual([]);
  });

  test('a song of his in which no voice is found is not passed off as one that sings', async () => {
    const silent = new Map(COLLECTION.slice(0, 2).map((t) => [t.id, sung([t]).get(t.id)!.map(() => 0)]));
    for (const id of ['8.1', '8.2', '9.1', '6.5']) {
      const on = await played(id, 2, COLLECTION, silent);
      // 6.5 and 9.1 keep their other deck for him.
      expect([...on].filter((t) => t.startsWith('practice-')).length, id).toBe(id === '8.2' ? 2 : 1);
    }
  });

  test('when he wants the practice songs, nothing is said about his own', async () => {
    for (const ownSongs of [true, false]) {
      const said = new Set<string>();
      // Two songs with voices, too far apart in tempo to run together.
      const pair = [song(1, 92, -9, 240), song(3, 124, -9, 240)];
      expectPass(await playDrill('8.2', 1, undefined, SHOWING, { showing: true, own: pair, voices: sung(pair), settings: { ownSongs }, look: (s) => { if (s.line) said.add(s.line.text); } }));
      expect([...said].some((t) => /your songs/i.test(t)), [...said].join(' | ')).toBe(false);
    }
  });

  test('the beat under a scratch is one of his slow songs, and without stems it makes room for the voice', async () => {
    for (const voices of [sung([]), sung(COLLECTION)]) {
      const seen: { bpm: number; mid: number; vocal: boolean }[] = [];
      expectPass(await playDrill('9.1', 1, undefined, SHOWING, { showing: true, own: COLLECTION, voices, look: (s) => {
        const d = s.engine.decks[0];
        if (d.track && d.playing) seen.push({ bpm: d.track.analysis!.grid.bpm, mid: d.knobs.mid, vocal: d.hasStems && d.stems.vocal });
      } }));
      expect(Math.max(...seen.map((x) => x.bpm))).toBeLessThanOrEqual(105);
      expect(seen.at(-1)).toMatchObject({ mid: voices.size > 0 ? 0.5 : 0.25, vocal: false });
    }
  });

  test('a night with more songs than he owns gets practice songs, and says so', () => {
    const { library, desk } = makeBench(COLLECTION.slice(0, 6));
    desk.change({ ownSongs: true });
    const count = (): number => library.view(null, '', 'title', false).length;
    expect([count(), library.filledUp]).toEqual([6, null]);
    library.ask(8);
    expect(count()).toBe(18);
    expect(library.filledUp).toBe('This one needs 8 different songs, and 6 of yours fit. Practice songs fill the rest of the list.');
    library.ask(6);
    expect([count(), library.filledUp]).toEqual([6, null]);
  });

  test('one song of his is enough to hear it, beside the practice song nearest in tempo', async () => {
    const on = await played('3.2', 1, [song(1, 101, -9, 220)]);
    expect(on).toContain('own-1');
    expect([...on].length).toBeGreaterThan(1);
    expect(await played('1.1', 1, [song(1, 174, -9, 220)])).toContain('own-1');
  });

  test('songs that would make a drill unfair stay out, with the reason in plain words', async () => {
    const odd = [
      song(1, 120, -9, 220, { missing: true }), song(2, 120, -9, 60), song(3, 200, -9, 220), song(4, 120, -9, 220, { analysis: null }),
      song(5, 120, -9, 220), song(6, 120, -9, 220),
    ];
    odd[4]!.analysis = { ...odd[4]!.analysis!, drifts: true };
    odd[5]!.analysis = { ...odd[5]!.analysis!, grid: { ...odd[5]!.analysis!.grid, beatsPerBar: 7 } };
    expect(odd.map(unfit)).toEqual(['the file has moved', 'it is too short', '200 BPM is too fast', 'it has not been measured yet', 'its tempo drifts', 'it counts 7 beats to the bar']);
    expect([...await played('3.2', 1, odd)].every((id) => id.startsWith('practice-'))).toBe(true);
    // He has pinned the beats of the drifting one himself, so now it can be trusted.
    expect(unfit({ ...odd[4]!, gridChecked: true })).toBeNull();
  });

  test('songs whose files moved while the app is open are found out at once, and the drill plays what is left', async () => {
    const tries = async (gone: Track[]): Promise<{ on: Set<string>; failed: number }> => {
      const on = new Set<string>();
      let asked = 0;
      expectPass(await playDrill('3.2', 1, undefined, SHOWING, {
        showing: true, own: COLLECTION.map((t) => ({ ...t })),
        prepare: (bench) => { for (const t of gone) bench.gone.add(t.source); const { load } = bench.desk; bench.desk.load = (deck, id, options) => { if (gone.some((t) => t.id === id)) asked++; return load.call(bench.desk, deck, id, options); }; },
        look: (s) => { for (const d of [0, 1] as const) { const id = s.engine.decks[d].track?.id; if (id) on.add(id); } },
      }));
      return { on, failed: asked };
    };
    const all = await tries(COLLECTION);
    expect([...all.on].every((id) => id.startsWith('practice-')), [...all.on].join()).toBe(true);
    expect(all.failed).toBe(1);
    const most = await tries(COLLECTION.slice(0, 14));
    expect([...most.on].every((id) => COLLECTION.slice(14).some((t) => t.id === id)), [...most.on].join()).toBe(true);
    expect(most.failed).toBeLessThanOrEqual(1);
  });

  test('a collection of 5,000 songs does not hold up the start of a drill', () => {
    // How often it looks at a song tells more than the time it takes, which depends on the computer. Comparing every song with every other one takes 50 million looks.
    let looks = 0;
    const many = Array.from({ length: 5000 }, (_, i) => { const track = song(i, 80 + (i * 0.37) % 60, -9, 220); const { analysis } = track; return Object.defineProperty(track, 'analysis', { get: () => { looks++; return analysis; } }); });
    const { library } = makeBench(many);
    const cast = new Cast(library, () => 0.5, { limit: OWN.mix, alone: false });
    looks = 0;
    const ids = [cast.id('glass-garden', 0, null)];
    ids.push(cast.id('lift-the-lights', 1, ids[0]!));
    expect(looks).toBeLessThan(1_000_000);
    const [a, b] = ids.map((x) => library.get(x)!.analysis!.grid.bpm);
    expect(Math.abs(a! / b! - 1)).toBeLessThanOrEqual(OWN.mix * 1.07);
  });

  test('with four songs the practice songs leave the list, and one switch brings them back', () => {
    const titles = (own: Track[], ownSongs = true): string[] => { const { library, desk } = makeBench(own); desk.change({ ownSongs }); return library.view(null, '', 'title', false).map((t) => t.id); };
    expect(titles(COLLECTION.slice(0, 3))).toHaveLength(15);
    expect(titles(COLLECTION.slice(0, 4)).sort()).toEqual(['own-0', 'own-1', 'own-2', 'own-3']);
    expect(titles(COLLECTION.slice(0, 4), false)).toHaveLength(16);
  });

  test('before he has a Gain knob, loud and quiet songs come in equally strong', async () => {
    const { desk, engine } = makeBench([song(1, 120, -6, 220), song(2, 121, -19, 220)]);
    desk.setGear(3);
    await desk.load(0, 'own-1'); await desk.load(1, 'own-2');
    expect(engine.loudness(0)).toBeCloseTo(-14, 1);
    expect(engine.loudness(1)).toBeCloseTo(-14, 1);
    desk.setGear(4);
    engine.resetDeck(0);
    await desk.load(0, 'own-1', { force: true });
    expect(engine.loudness(0)).toBeCloseTo(-6, 1);
  });
});
