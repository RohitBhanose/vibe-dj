import { describe, test } from 'vitest';
import { handBlend } from '@/lessons/ears';
import { other } from '@/shared/types';
import { crate, expectNight, opening, playGig } from './night';

describe('D3 Gig 2', () => {
  test('a DJ who matches tempo, beat and level by hand passes', async () => {
    expectNight(await playGig('gig-2', function* (h, run) {
      const songs = crate(run.random, { from: 116 });
      yield* opening(h, songs.next().value);
      for (;;) { yield* h.load(other(h.s.room), songs.next().value); yield* h.wait_(20); yield* handBlend(h, 24); }
    }), 'passed');
  });
  test('starting on the beat without matching the tempo fails on beatmatching', async () => {
    expectNight(await playGig('gig-2', function* (h, run) {
      const songs = crate(run.random, { from: 116 });
      yield* opening(h, songs.next().value);
      for (;;) { yield* h.load(other(h.s.room), songs.next().value); yield* h.wait_(20); yield* handBlend(h, 24, { tempo: false, tight: 0 }); }
    }), 'beatmatch');
  });
  test('making every song louder than the one before fails on loudness', async () => {
    let quiet = false;
    expectNight(await playGig('gig-2', function* (h, run) {
      const songs = crate(run.random, { from: 116 });
      yield* opening(h, songs.next().value);
      for (;;) {
        yield* h.load(other(h.s.room), songs.next().value); yield* h.wait_(20);
        const to = other(h.s.room);
        const blend = handBlend(h, 24);
        // The same good mix, except that a hand turns Gain far off just before the crossfader opens.
        for (let step = blend.next(); !step.done; step = blend.next()) {
          yield step.value;
          if (h.engine.decks[to].playing && h.engine.level(to) < 0.02) h.s.controls.get(`${to + 1}.gain`).set(quiet ? 0.3 : 0.85);
        }
        quiet = !quiet;
      }
    }), 'loudness');
  });
  test('two songs are too few for a party', async () => {
    expectNight(await playGig('gig-2', function* (h, run) {
      const songs = crate(run.random, { from: 116, only: 2 });
      yield* opening(h, songs.next().value);
      for (;;) { yield* h.load(other(h.s.room), songs.next().value); yield* h.wait_(20); yield* handBlend(h, 24); }
    }), 'too few songs');
  });
});
