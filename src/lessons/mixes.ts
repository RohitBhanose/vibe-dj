import type { Transition } from '@/judge/judge';
import { PHRASE_BARS, timeAt } from '@/shared/music';
import { other, type DeckId } from '@/shared/types';
import type { PutOptions } from './scene';
import type { Stage } from './stage';
import type { Gauge, Play } from './types';

export interface Fault { code: string; text: string }

export interface MixPlan {
  /** Practice songs in the order they are handed to the player. They start over when there are not enough. */
  songs: string[];
  goal: number;
  allowed: number;
  check(t: Transition): Fault | null;
  good(t: Transition): string;
  /** How the next song is put on its deck. */
  next?: (index: number) => PutOptions;
  /** Called when the next song lies ready. */
  handed?: (deck: DeckId) => void;
  tick?: () => void;
  /** The songs run out in this drill. The one that is playing may never be left standing at its end. */
  ending?: number;
}

/** How far the beat of the new song lies beside that of the old one. The live meter of the first star. */
export const offsetGauge = (s: Stage, within = 20, deck: () => DeckId = () => other(s.room)): Gauge => ({
  label: 'Distance between the two beats', unit: 'ms', within, range: 160, digits: 0, ends: ['New song late', 'New song early'],
  read: () => (s.engine.decks[0].playing && s.engine.decks[1].playing ? s.engine.beatOffsetMs(deck()) : null),
});

export const beatsText = (n: number): string => { const r = Math.round(n); return r === 1 ? '1 beat' : `${r} beats`; };

/**
 * Song after song: one plays, the next lies ready, and every finished transition is checked.
 * The drill loads the songs so that the player's hands stay on the move they are learning.
 */
export async function mixes(s: Stage, plan: MixPlan): Promise<Play> {
  const { engine, judge } = s;
  s.aimFor(plan.goal, plan.allowed);
  s.gauge = offsetGauge(s);
  let used = 1;
  const song = (): string => plan.songs[used++ % plan.songs.length]!;
  const hand = async (deck: DeckId): Promise<void> => {
    const index = used - 1;
    await s.put(deck, song(), plan.next?.(index));
    plan.handed?.(deck);
  };
  await s.put(0, plan.songs[0]!, { beat: PHRASE_BARS * 4, play: true });
  engine.setCrossfader(0);
  await hand(1);
  const renew = (deck: DeckId): void => { s.changing = true; void hand(deck).catch(() => { s.fail('song', 'The next song could not be loaded. Try the drill again.'); }).finally(() => { s.changing = false; s.at(0); }); };
  return {
    tick() {
      if (s.changing) return;
      // Nobody may be left in silence for long. The song before comes back and the try counts as a miss.
      if (judge.silence() > 5) {
        const room = s.room;
        judge.reset();
        s.miss('gap', 'The room went quiet for five seconds. The song is back. Start the next one before you let this one go.');
        if (s.result) return;
        engine.resetDeck(room); engine.setCrossfader(room);
        if (plan.ending) engine.seek(room, timeAt(engine.grid(room)!, PHRASE_BARS * 4));
        if (engine.decks[room].track) engine.play(room);
        renew(other(room));
        return;
      }
      plan.tick?.();
    },
    transition(t) {
      const fault = t.measures.silence > 0.25 ? { code: 'gap', text: `There was a hole of ${t.measures.silence.toFixed(1)} seconds between the songs. Let the new one start before the old one goes.` } : plan.check(t);
      if (fault) s.miss(fault.code, fault.text); else s.good(plan.good(t));
      if (s.result) return;
      s.changing = true;
      // An echo may ring out before the deck is cleared.
      s.after(Math.max(0.4, engine.decks[t.from].tailUntil - engine.now()), () => renew(t.from));
    },
  };
}
