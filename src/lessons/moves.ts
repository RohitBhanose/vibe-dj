import { AUDIO } from '@/shared/tuning';
import { other, type DeckId, type Technique } from '@/shared/types';
import { ready } from './bedroom';
import type { Hands, Script } from './hands';
import { cleanBlend } from './mixer';
import { at } from './pair';

/** Ways out of a song, as whole moves of the hands. Demos, called drills and gigs all use these. */
export type Move = Extract<Technique, 'bass swap' | 'cut' | 'echo out' | 'filter fade' | 'loop out' | 'backspin'>;

/** The crossfader all the way on the song that plays, so that the next one can run unheard. */
export function* closeSide(h: Hands, deck: DeckId): Script { if (Math.abs(h.engine.crossfader - h.side(deck)) > 0.02) yield* h.move('crossfader', h.side(deck), 0.5); }

/** Sync is a switch. A hand that knows its desk only presses it when the light is off. */
export function* syncOn(h: Hands, deck: DeckId): Script { if (!h.engine.decks[deck].sync) yield* h.press(at(deck, 'sync')); }

/** Both run in step, only one is heard, and on the line the crossfader jumps. */
export function* cut(h: Hands, size = 32): Script {
  yield ready(h);
  const from = h.s.room, to = other(from);
  yield* closeSide(h, from);
  yield* syncOn(h, to);
  h.say('Start it in step. The room does not hear it yet.');
  yield* h.startOn(to, size, 3);
  h.say('Hand on the crossfader. On the line, one quick push.');
  yield* h.reach('crossfader');
  yield* h.beat(from, h.line(from, 8, 6), 0.05);
  yield* h.move('crossfader', h.side(to), 0.08);
  yield* h.wait_(0.8);
}

/** Leave through the echo and land the new song on the one. */
export function* echoOut(h: Hands, size = 4): Script {
  yield ready(h);
  const from = h.s.room, to = other(from);
  h.say('Crossfader in the middle. The new song is still silent, because it has not started.');
  yield* h.move('crossfader', 0.5, 0.6);
  const line = h.line(from, size, 4);
  h.say('On the one: Echo Out here, Play there.');
  h.at = at(from, 'echoout');
  yield* h.beat(from, line, 0.06);
  h.tapNow(at(from, 'echoout'));
  yield* h.beat(from, line, AUDIO.startLead);
  h.tapNow(at(to, 'play'));
  yield* h.wait_(0.1);
  h.pressed = false;
  yield* h.wait_(3.2);
}

/** Two beats of spinning record, and the new song on the one. */
export function* backspin(h: Hands, size = 4): Script {
  yield ready(h);
  const from = h.s.room, to = other(from);
  const { engine } = h;
  h.say('Crossfader in the middle, one hand on each deck.');
  yield* h.move('crossfader', 0.5, 0.6);
  const line = h.line(from, size, 6);
  h.say('On beat 3 the old record spins back.');
  h.at = at(from, 'backspin');
  yield* h.beat(from, line - 2);
  const due = engine.now() + ((line - engine.beat(from)!) * 60) / engine.bpm(from)! - AUDIO.startLead + h.manner.error();
  h.tapNow(at(from, 'backspin'));
  yield* h.wait_(0.1);
  h.pressed = false;
  h.at = at(to, 'play');
  h.say('And the new one lands on the one.');
  yield () => engine.now() >= due;
  h.tapNow(at(to, 'play'));
  yield* h.wait_(0.1);
  h.pressed = false;
  yield* h.wait_(1.5);
}

/** The old song leaves thinner and thinner. */
export function* filterFade(h: Hands, size = 32): Script {
  yield ready(h);
  const from = h.s.room, to = other(from);
  yield* closeSide(h, from);
  yield* syncOn(h, to);
  yield* h.startOn(to, size, 3);
  yield* h.glide('crossfader', 0.5, from, 2);
  h.say('Turn the filter of the old song, slowly, all the way.');
  yield* h.glide(at(from, 'filter'), 1, from, 14);
  yield* h.glide('crossfader', h.side(to), from, 2);
  yield* h.wait_(0.8);
}

/** The old song goes round in four beats until nobody needs it any more. */
export function* loopOut(h: Hands): Script {
  yield ready(h);
  const from = h.s.room, to = other(from);
  yield* closeSide(h, from);
  yield* syncOn(h, to);
  h.say('Loop the old song.');
  yield* h.pressAt(at(from, 'loop'), from, h.line(from, 4, 2));
  yield* h.pressOnLine(at(to, 'play'), from, 4, 3, AUDIO.startLead);
  yield* h.move('crossfader', 0.5, 1);
  h.say('Let it turn a few times, then slide across.');
  yield* h.beats(to, 10);
  yield* h.move('crossfader', h.side(to), 1.2);
  yield* h.wait_(0.8);
}

export const MOVES: Record<Move, (h: Hands, size?: number) => Script> = {
  *'bass swap'(h, size = 32) { yield ready(h); yield* closeSide(h, h.s.room); yield* cleanBlend(h, 14, { size }); },
  cut, 'echo out': echoOut, backspin, 'filter fade': filterFade, 'loop out': loopOut,
};

/** Flip through the pad pages until this one is up. */
export function* padPage(h: Hands, deck: DeckId, page: string): Script {
  for (let i = 0; i < 9 && h.s.desk.padPage[deck] !== page; i++) yield* h.press(at(deck, 'padpage'));
}

/** The voice of the next song over the beat of this one, and then across. */
export function* mashup(h: Hands, beats = 20): Script {
  yield ready(h);
  const from = h.s.room, to = other(from);
  yield* closeSide(h, from);
  yield* syncOn(h, to);
  yield* padPage(h, to, 'stems');
  yield* h.press(at(to, 'pad5'));
  yield* h.startOn(to, 32, 3);
  yield* padPage(h, from, 'stems');
  yield* h.press(at(from, 'pad1'));
  yield* h.move('crossfader', 0.5, 1);
  yield* h.beats(from, beats);
  yield* h.press(at(to, 'pad8'));
  yield* h.move('crossfader', h.side(to), 1);
  yield* h.wait_(0.8);
}
