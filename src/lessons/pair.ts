import { timeAt, wrap } from '@/shared/music';
import { DECKS, other, type DeckId } from '@/shared/types';
import type { PadPage } from '@/desk/pads';
import type { Hands } from './hands';
import type { Stage } from './stage';

/** Controls of the deck a step is about: the one that waits, unless the drill says otherwise. */
export const onNew = (...names: string[]) => (s: Stage): string[] => names.map((n) => `${(s.focus ?? other(s.room)) + 1}.${n}`);
export const onOld = (...names: string[]) => (s: Stage): string[] => names.map((n) => `${other(s.focus ?? other(s.room)) + 1}.${n}`);

/** Pads that only do what the step says while their page is up. Until then, the way to that page. */
export const pads = (deck: DeckId, page: PadPage, ...numbers: number[]) => (s: Stage): string[] =>
  (s.desk.padPage[deck] === page ? numbers.map((n) => `pad${n}`) : ['padpage', `page-${page}`]).map((name) => at(deck, name));

/** Beat 1 of the first drop. From here on a practice song keeps its drums and bass until the end. */
export const DROP = 128;

/** Both decks from the same beat at the same moment. */
export function together(s: Stage, beat = DROP): void {
  const { engine } = s;
  for (const d of DECKS) { engine.pause(d); engine.seek(d, timeAt(engine.grid(d)!, beat)); }
  for (const d of DECKS) engine.play(d);
}

/** Start a deck so that it falls into step with the one that is playing, bar on bar. */
export function joinIn(s: Stage, deck: DeckId): void {
  const { engine } = s;
  engine.play(deck);
  const off = wrap(engine.beat(deck)! - engine.beat(other(deck))!, 4);
  engine.slide(deck, (-off * 60 * engine.rate(deck)) / engine.bpm(deck)!);
}

/** Push a playing deck until its beat lies this many ms ahead of the other. Negative is behind. */
export function misplace(s: Stage, deck: DeckId, ms: number): void {
  const { engine } = s;
  engine.slide(deck, ((ms - engine.beatOffsetMs(deck)!) / 1000) * engine.rate(deck));
}

/** A size between two limits, to either side. */
export const either = (s: Stage, low: number, high: number): number => (low + s.random() * (high - low)) * (s.random() < 0.5 ? -1 : 1);

export const at = (deck: DeckId, name: string): string => `${deck + 1}.${name}`;

/** The slider position that gives a tempo in percent. */
export const pitchAt = (h: Hands, deck: DeckId, percent: number): number => 0.5 + percent / h.engine.decks[deck].pitchRange / 2;
