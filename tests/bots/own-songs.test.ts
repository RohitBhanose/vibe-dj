import { describe, expect, test } from 'vitest';
import { unfit } from '@/desk/library';
import { DRILLS } from '@/lessons/curriculum';
import { SHOWING } from '@/lessons/hands';
import type { StarLevel, Track } from '@/shared/types';
import { makeBench, practiceTracks } from '../unit/bench';
import { expectPass, playDrill } from './rig';

/** A song as it comes from his disk: its own tempo, its own loudness, and a first beat somewhere behind the start. */
const song = (n: number, bpm: number, loudness: number, seconds: number, change: Partial<Track> = {}): Track => ({
  ...practiceTracks()[0]!, id: `own-${n}`, source: `C:\\Music\\song ${n}.mp3`, title: `Song ${n}`, artist: `Singer ${n % 5}`, genre: ['Bollywood', 'Marathi', '', 'House'][n % 4]!, duration: seconds, gridChecked: false,
  analysis: { grid: { bpm, beatsPerBar: 4, anchors: [{ beat: 0, time: 0.11 + (n * 0.37) % 2.3 }] }, drifts: false, key: `${1 + (n * 5) % 12}${n % 2 ? 'A' : 'B'}`, loudness, lufs: loudness, peak: 0.99 }, ...change,
});
/** Loud and quiet ones, slow and fast ones, as a real collection has them. */
const COLLECTION = [92, 94, 95.5, 97, 100, 104.2, 105, 108, 110.5, 118, 120.02, 122, 124, 125.4, 128, 128, 130, 140].map((bpm, i) => song(i, bpm, -8 - (i * 7) % 9, 190 + (i * 37) % 130));

const shown = DRILLS.filter((d) => d.demo);
const played = async (id: string, stars: StarLevel, own: Track[], seed = 100 + stars): Promise<Set<string>> => {
  const on = new Set<string>();
  expectPass(await playDrill(id, stars, undefined, SHOWING, { showing: true, own, seed, look: (s) => { for (const d of s.engine.decks) if (d.track) on.add(d.track.id); } }));
  return on;
};

describe('his own songs in the drills', () => {
  test.each(shown.flatMap((d) => ([1, 2, 3] as StarLevel[]).map((stars) => [d.id, stars] as const)))('%s at %i stars can be played with his own songs, and only with them', async (id, stars) => {
    const on = await played(id, stars, COLLECTION);
    const drill = DRILLS.find((d) => d.id === id)!;
    const practice = [...on].filter((t) => t.startsWith('practice-')).length;
    if (drill.practice?.all) expect(practice).toBe(on.size);
    else expect(practice, [...on].join()).toBe(drill.practice ? 1 : 0);
  });

  test('only eleven of the 48 drills need a practice song, none of them before level 6, and each says why', () => {
    const need = DRILLS.filter((d) => d.practice);
    expect(Math.min(...need.map((d) => d.level))).toBe(6);
    for (const d of need) expect(d.practice!.why).toMatch(/because/);
    expect(need.map((d) => d.id)).toMatchInlineSnapshot(`
      [
        "6.5",
        "8.1",
        "8.2",
        "8.3",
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
    const mixed = await played(id, 2, [88, 105, 126, 174].map((bpm, i) => song(i, bpm, -9 - i * 2, 200)));
    const alike = await played(id, 2, [126, 126, 127, 128, 128].map((bpm, i) => song(i, bpm, -7 - i, 200)));
    // 10.3 never puts a song on a deck.
    if (id === '10.3' || DRILLS.find((d) => d.id === id)!.practice?.all) return;
    for (const on of [mixed, alike]) expect([...on].some((t) => t.startsWith('own-')), [...on].join()).toBe(true);
  });

  test('a jump takes one of his slow songs and one of his fast ones', async () => {
    const bpms = [...await played('7.4', 2, COLLECTION)].map((id) => COLLECTION.find((t) => t.id === id)!.analysis!.grid.bpm).sort((a, b) => a - b);
    expect(bpms).toHaveLength(2);
    expect(bpms[1]! / bpms[0]!).toBeGreaterThan(1.2);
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
