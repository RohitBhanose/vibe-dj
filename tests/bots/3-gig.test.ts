import { describe, test } from 'vitest';
import { mashup, MOVES, type Move } from '@/lessons/moves';
import type { Hands, Script } from '@/lessons/hands';
import { other } from '@/shared/types';
import { crate, expectNight, opening, playGig, type NightBot } from './night';

/** Song after song with these moves in turn. */
const night = (moves: ((h: Hands) => Script)[], { wait = 25, only }: { wait?: number; only?: number } = {}): NightBot => function* (h, run) {
  const songs = crate(run.random, { from: 96, only });
  yield* opening(h, songs.next().value);
  for (let i = 0; ; i++) { yield* h.load(other(h.s.room), songs.next().value); yield* h.wait_(wait); yield* moves[i % moves.length]!(h); }
};
const use = (...names: Move[]): ((h: Hands) => Script)[] => names.map((n) => (h: Hands) => MOVES[n](h, 32));

describe('D3 Gig 3', () => {
  test('a DJ with six ways out and one mashup passes', async () => {
    expectNight(await playGig('gig-3', night([...use('bass swap', 'echo out'), (h) => mashup(h, 22), ...use('filter fade', 'backspin', 'cut', 'loop out')])), 'passed');
  });
  test('one trick all night is too few', async () => { expectNight(await playGig('gig-3', night([...use('bass swap'), (h) => mashup(h, 22), ...use('bass swap')])), 'too few techniques'); });
  test('many tricks but no mashup', async () => { expectNight(await playGig('gig-3', night(use('bass swap', 'echo out', 'filter fade', 'cut', 'loop out'))), 'no mashup'); });
  test('five good moves and then carelessness for the rest of the night misses the average', async () => {
    // The next song starts anywhere, at its own tempo, and the room hears both basslines.
    const sloppy = (h: Hands): Script => (function* () {
      const from = h.s.room, to = other(from);
      if (h.engine.decks[to].sync) yield* h.press(`${to + 1}.sync`);
      yield* h.move(`${to + 1}.pitch`, 0.5, 0.2);
      yield* h.move(`${to + 1}.gain`, 0.75, 0.3);
      yield* h.press(`${to + 1}.play`);
      yield* h.move('crossfader', 0.5, 0.5);
      yield* h.wait_(9);
      yield* h.move('crossfader', h.side(to), 0.5);
      yield* h.wait_(1.2);
    })();
    expectNight(await playGig('gig-3', night([...use('echo out', 'backspin', 'loop out', 'filter fade'), (h) => mashup(h, 22), ...Array.from({ length: 80 }, () => sloppy)])), 'low score');
  });
  test('seven songs are too few for half an hour', async () => { expectNight(await playGig('gig-3', night([...use('bass swap', 'echo out'), (h) => mashup(h, 22), ...use('filter fade', 'cut')], { only: 5 })), 'too few songs'); });
});
