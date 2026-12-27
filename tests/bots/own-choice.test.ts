import { describe, expect, test } from 'vitest';
import { DRILLS } from '@/lessons/curriculum';
import { SHOWING } from '@/lessons/hands';
import type { DeckSongs, Settings, TrackList } from '@/shared/model';
import type { StarLevel, Track } from '@/shared/types';
import { COLLECTION, song, sung } from './collection';
import { expectPass, playDrill } from './rig';

/** The songs each deck played, in the order in which they were put there. */
async function songs(id: string, stars: StarLevel, own: Track[], settings: Partial<Settings>, list?: string[]): Promise<[string[], string[]]> {
  const on: [string[], string[]] = [[], []];
  const lists: TrackList[] = list ? [{ id: 'mine-1', name: 'Party', kind: 'list', trackIds: list, rule: '' }] : [];
  // The drills that want a voice can only take his songs once these have stems.
  const voices = sung(DRILLS.find((d) => d.id === id)!.practice?.stems ? own : []);
  expectPass(await playDrill(id, stars, undefined, SHOWING, {
    showing: true, own, voices, settings, prepare: ({ library }) => { library.lists = lists; },
    look: (s) => { for (const d of [0, 1] as const) { const track = s.engine.decks[d].track?.id; if (track && on[d].at(-1) !== track) on[d].push(track); } },
  }));
  return on;
}
const CHOOSING = DRILLS.filter((d) => d.demo && !d.library && !d.practice?.all);
/** It has a deck that only ever plays a practice song. */
const fixed = (drill: string): boolean => { const { practice } = DRILLS.find((d) => d.id === drill)!; return practice !== undefined && !practice.stems; };
const id = (bpm: number): string => COLLECTION.find((t) => t.analysis!.grid.bpm === bpm)!.id;

describe('songs he picked himself', () => {
  test.each(CHOOSING.map((d) => d.id))('%s plays the two songs he put on the decks, however far apart they are', async (drill) => {
    for (const pair of [[id(92), id(124)], [id(140), id(97)], [id(120.02), id(118)]] as DeckSongs[]) {
      for (const stars of [1, 3] as const) {
        const [one, two] = await songs(drill, stars, COLLECTION, { deckSongs: pair });
        expect(one[0], 'deck 1').toBe(pair[0]);
        // Some drills leave deck 2 to him.
        if (two.length > 0 && drill !== '1.1' && drill !== '12.1' && !fixed(drill)) expect(two[0], 'deck 2').toBe(pair[1]);
      }
    }
  });

  test.each(CHOOSING.map((d) => d.id))('%s takes its songs from the list he chose and from nowhere else', async (drill) => {
    const list = [id(100), id(128), id(105), id(94), id(118)];
    const on = (await songs(drill, 2, COLLECTION, { songsFrom: 'mine-1' }, list)).flat();
    // In 1.1 he picks the second song himself, and a wrong song on the deck is one of the faults of 12.4.
    if (drill === '1.1' || drill === '12.4') return;
    expect(on.filter((t) => !list.includes(t)).length, on.join()).toBeLessThanOrEqual(fixed(drill) ? 1 : 0);
  });

  test('a drill with many songs plays his list in its order, and the next drill goes on from there', async () => {
    const list = [id(100), id(105), id(97), id(104.2), id(94)];
    const [one, two] = await songs('3.3', 1, COLLECTION, { songsFrom: 'mine-1' }, list);
    expect([one[0], two[0], one[1], two[1]]).toEqual(list.slice(0, 4));
  });

  test('a song that cannot carry a drill is left out, and a practice song may be chosen too', async () => {
    const drifting = song(90, 121, -9, 220); drifting.analysis = { ...drifting.analysis!, drifts: true };
    const [one] = await songs('3.1', 1, [...COLLECTION, drifting], { deckSongs: ['own-90', null] });
    expect(one[0]).toMatch(/^own-(?!90)/);
    const [practice] = await songs('3.1', 1, COLLECTION, { deckSongs: ['practice-lezim-lane', null] });
    expect(practice[0]).toBe('practice-lezim-lane');
  });
});
