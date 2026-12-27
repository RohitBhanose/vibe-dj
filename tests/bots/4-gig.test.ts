import { describe, expect, test } from 'vitest';
import type { Fault } from '@/lessons/chaos';
import { handBlend } from '@/lessons/ears';
import type { GigRun } from '@/lessons/gigs';
import type { Hands, Script, Wait } from '@/lessons/hands';
import { closeSide, MOVES, type Move } from '@/lessons/moves';
import { repair } from '@/lessons/saves';
import { SONGS } from '@/pack/songs';
import { matchRate } from '@/shared/music';
import { other } from '@/shared/types';
import { expectNight, opening, playGig, type NightBot } from './night';

/** Leaves Sync alone, also when it was still lit from an earlier song. */
function* syncOff(h: Hands): Script { for (const d of [1, 2]) if (h.engine.decks[d - 1]!.sync) yield* h.press(`${d}.sync`); }
/** These two need no common tempo, so the next song starts at its own. */
const byHand = (move: 'echo out' | 'backspin') => function* (h: Hands): Script { yield* syncOff(h); yield* MOVES[move](h, 32); };
const withSync = (move: Move) => (h: Hands): Script => MOVES[move](h, 32);
function* blend(h: Hands): Script {
  yield* syncOff(h);
  const to = other(h.s.room);
  // A song far away in tempo needs a longer slider.
  const need = Math.abs(matchRate(h.engine.grid(to)!.bpm, h.engine.bpm(h.s.room)!) - 1) * 100;
  while (h.engine.decks[to].pitchRange < Math.min(need, 50)) yield* h.press(`${to + 1}.range`);
  yield* handBlend(h, 14);
}

/**
 * One move, with an eye on everything else. When something breaks before the next song is heard, it is repaired first
 * and the move starts again. In the middle of a blend it is repaired in passing.
 */
function* careful(h: Hands, run: GigRun, make: () => Script, ready: () => Script): Script {
  const handled = new Set<Fault>();
  let move = make();
  for (;;) {
    const next = move.next();
    if (next.done) return;
    const wait: Wait = next.value;
    const fresh = (): Fault | null => { const f = run.chaos?.current ?? null; return f && !handled.has(f) ? f : null; };
    yield () => fresh() !== null || wait();
    const f = fresh();
    if (!f) continue;
    handled.add(f);
    const mixing = run.judge.running !== null;
    yield* h.wait_(1.5);
    yield* repair(h, f);
    if (mixing) { yield wait; continue; }
    const to = other(run.room);
    yield* closeSide(h, run.room);
    if (h.engine.decks[to].playing) yield* h.press(`${to + 1}.stop`);
    yield* ready();
    move = make();
  }
}

/** Up through the tempos and down again, so that neighbours always fit. */
function* upAndDown(only?: number): Generator<string, string, void> {
  const all = SONGS.filter((s) => s.beatsPerBar === 4 && s.quieter === 0).map((s) => s.slug).slice(0, only);
  const round = [...all, ...all.slice(1, -1).reverse()];
  for (let i = 0; ; i++) yield round[i % round.length]!;
}

/** How much is left of the song that plays. */
const secondsLeft = ({ engine, s }: Hands): number => (engine.decks[s.room].track!.duration - engine.position(s.room)) / engine.rate(s.room);

interface Style { wait?: number; only?: number; repairs?: boolean; loud?: boolean }
const night = (moves: ((h: Hands) => Script)[], { wait = 60, only, repairs = true, loud = false }: Style = {}): NightBot => function* (h, run) {
  const songs = upAndDown(only);
  yield* opening(h, songs.next().value);
  if (loud) yield* h.move('master', 1, 0.5);
  for (let i = 0; ; i++) {
    const move = moves[i % moves.length]!;
    // After a repair there is no time to listen for another minute.
    const due = h.engine.now() + wait;
    // The next song lies ready, whatever fell off the deck in the meantime.
    const ready = function* (): Script { const to = other(run.room); if (!h.engine.decks[to].track) yield* h.load(to, songs.next().value); };
    const turn = function* (): Script { yield* ready(); yield () => h.engine.now() >= due || secondsLeft(h) < 45; yield* move(h); };
    if (repairs) yield* careful(h, run, turn, ready); else yield* turn();
    yield () => !run.judge.running;
    const old = other(run.room);
    h.engine.eject(old);
    h.engine.resetDeck(old);
  }
};
const SIX = [blend, byHand('echo out'), withSync('filter fade'), byHand('backspin'), withSync('loop out'), blend, withSync('cut')];

describe('D3 Gig 4', () => {
  test('a headliner passes: one hour, six ways to mix, half of them by hand, and faults put right', async () => {
    const played = await playGig('gig-4', night(SIX));
    expectNight(played, 'passed');
    expect(played.run.elapsed).toBeGreaterThanOrEqual(3600); expect(played.run.chaos!.saved).toBeGreaterThanOrEqual(3); expect(played.run.log.gaps).toEqual([]);
  });
  test('Sync all night is not a headliner', async () => { expectNight(await playGig('gig-4', night([withSync('bass swap'), withSync('filter fade'), withSync('loop out'), withSync('cut'), byHand('echo out'), withSync('bass swap'), byHand('backspin'), withSync('filter fade')])), 'too much Sync'); });
  test('two moves for an hour are too few', async () => { expectNight(await playGig('gig-4', night([blend, byHand('echo out')])), 'too few techniques'); });
  test('a DJ who never notices what broke', async () => { expectNight(await playGig('gig-4', night(SIX, { repairs: false })), 'faults not saved'); });
  test('eight songs in an hour are too few', async () => { expectNight(await playGig('gig-4', night(SIX, { only: 7 })), 'too few songs'); });
  test('one silence is one too many', async () => {
    let gone = false;
    const careless: NightBot = function* (h, run) {
      const play = night(SIX)(h, run);
      for (let n = play.next(); !n.done; n = play.next()) {
        yield n.value;
        if (!gone && run.elapsed > 600 && !run.judge.running && !run.chaos?.current) { gone = true; const on = run.room; yield* h.press(`${on + 1}.play`); yield* h.wait_(1.2); yield* h.press(`${on + 1}.play`); }
      }
    };
    expectNight(await playGig('gig-4', careless), 'silence');
  });
  test('a master in the red all night is too loud', async () => { expectNight(await playGig('gig-4', night(SIX, { loud: true })), 'too loud'); });
});
