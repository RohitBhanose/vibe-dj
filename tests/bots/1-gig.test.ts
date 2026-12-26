import { describe, test } from 'vitest';
import { ready, syncedBlend } from '@/lessons/bedroom';
import { other } from '@/shared/types';
import { crate, expectNight, playGig, type NightBot } from './night';

const opening = function* (h: Parameters<NightBot>[0], song: string): ReturnType<NightBot> { yield* h.load(0, song); yield* h.press('1.play'); yield* h.wait_(2); };

describe('D3 Gig 1', () => {
  test('a careful beginner with Sync passes', async () => {
    expectNight(await playGig('gig-1', function* (h, run) {
      const songs = crate(run.random);
      yield* opening(h, songs.next().value);
      for (;;) { yield* h.load(other(h.s.room), songs.next().value); yield* h.wait_(20); yield* syncedBlend(h, 24); }
    }), 'passed');
  });
  test('two songs over and over are too few', async () => {
    expectNight(await playGig('gig-1', function* (h, run) {
      const songs = crate(run.random, 2);
      yield* opening(h, songs.next().value);
      for (;;) { yield* h.load(other(h.s.room), songs.next().value); yield* h.wait_(20); yield* syncedBlend(h, 24); }
    }), 'too few songs');
  });
  test('stopping one song before starting the next leaves silences', async () => {
    expectNight(await playGig('gig-1', function* (h, run) {
      const songs = crate(run.random);
      yield* opening(h, songs.next().value);
      for (;;) {
        yield* h.load(other(h.s.room), songs.next().value); yield* h.wait_(40);
        const from = h.s.room, to = other(from);
        yield* h.press(`${from + 1}.play`); yield* h.wait_(1); yield* h.move('crossfader', h.side(to), 0.3); yield* h.press(`${to + 1}.play`); yield* h.wait_(1);
      }
    }), 'silence');
  });
  test('blends without tempo, beat or phrase score too low', async () => {
    expectNight(await playGig('gig-1', function* (h, run) {
      const songs = crate(run.random);
      yield* opening(h, songs.next().value);
      for (;;) {
        yield* h.load(other(h.s.room), songs.next().value); yield* h.wait_(20);
        yield ready(h);
        const from = h.s.room, to = other(from);
        yield* h.pressAt(`${to + 1}.play`, from, h.line(from, 4) + 1.4); yield* h.move('crossfader', 0.5, 2); yield* h.wait_(8); yield* h.move('crossfader', h.side(to), 2); yield* h.wait_(1);
      }
    }), 'low score');
  });
  test('leaving the deck empty ends the night early', async () => {
    expectNight(await playGig('gig-1', function* (h, run) { yield* opening(h, crate(run.random).next().value); yield* h.wait_(20); yield* h.press('1.play'); yield* h.wait_(60); }), 'empty floor');
  });
});
