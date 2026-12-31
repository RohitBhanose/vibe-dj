import type { Engine } from '@/audio/engine';
import { mod } from '@/shared/music';
import { AUDIO } from '@/shared/tuning';
import { other, type DeckId } from '@/shared/types';
import type { Scene } from './scene';
import type { Stage } from './stage';

/** What the hands are waiting for. */
export type Wait = () => boolean;
export type Script = Generator<Wait, void, void>;

export interface Manner {
  /** Seconds a hand needs to reach the next control. */
  reach: number;
  /** Timing error in seconds, asked for anew at every timed press. */
  error: () => number;
}
/** Hands slow enough to follow with the eyes. */
export const SHOWING: Manner = { reach: 0.45, error: () => 0 };

/**
 * Hands that work the real controls in time with the music. A script is a generator that yields what it waits for.
 * The same script is the demo the player watches and the good bot of the tests.
 */
export class Hands {
  /** The control under the hand, for the ghost on the screen. */
  at: string | null = null;
  pressed = false;
  caption = '';
  done = false;
  private readonly script: Script;
  private wait: Wait | null = null;
  readonly engine: Engine;

  constructor(readonly s: Scene, script: (h: Hands) => Script, readonly manner: Manner = SHOWING) {
    this.engine = s.engine;
    this.script = script(this);
  }

  tick(): void {
    if (this.done) return;
    for (let i = 0; i < 50 && (!this.wait || this.wait()); i++) {
      const next = this.script.next();
      if (next.done) { this.done = true; this.at = null; return; }
      this.wait = next.value;
    }
  }

  say(caption: string): void { this.caption = caption; this.s.changed(); }

  // ---- waiting

  *wait_(seconds: number): Script { const end = this.engine.now() + seconds; yield () => this.engine.now() >= end; }
  *until(ready: Wait): Script { yield ready; }

  /** Until a deck reaches a beat, `early` seconds ahead of it. */
  *beat(deck: DeckId, beat: number, early = 0): Script {
    const error = this.manner.error();
    // Half a tick early on average, so the press lands around the beat and not after it.
    yield () => {
      const { engine } = this;
      const now = engine.beat(deck);
      return now === null || ((beat - now) * 60) / engine.bpm(deck)! <= early - error + 0.002;
    };
  }

  /** The next beat that is a multiple of `size`, at least `ahead` beats away. */
  line(deck: DeckId, size: number, ahead = 1): number { return Math.ceil((this.engine.beat(deck)! + ahead) / size) * size; }

  // ---- touching

  *reach(id: string): Script {
    if (this.at === id) return;
    this.at = id;
    yield* this.wait_(this.manner.reach);
  }

  /** Act now. The hand should already be there. */
  tapNow(id: string): void {
    const control = this.s.controls.get(id);
    if (!this.s.controls.visible(id)) throw new Error(`The hands reached for ${id}, which is not on the desk`);
    this.at = id;
    if (control.deck !== null) this.s.desk.activeDeck = control.deck;
    control.down();
    control.up();
    this.pressed = true;
  }

  *press(id: string): Script {
    yield* this.reach(id);
    this.tapNow(id);
    yield* this.wait_(0.12);
    this.pressed = false;
  }

  /** Press exactly on a beat of a deck. */
  *pressAt(id: string, deck: DeckId, beat: number, early = 0): Script {
    this.at = id;
    yield* this.beat(deck, beat, early);
    this.tapNow(id);
    yield* this.wait_(0.1);
    this.pressed = false;
  }

  /** Press on the next line of a deck. It counts seconds, so it also works on a deck that repeats a loop or jumps back a phrase. */
  *pressOnLine(id: string, deck: DeckId, size: number, ahead = 1, early = 0): Script {
    const { engine } = this;
    this.at = id;
    const left = mod(-(engine.beat(deck)! + ahead), size) + ahead;
    const due = engine.now() + (left * 60) / engine.bpm(deck)! - early + this.manner.error() - 0.002;
    yield () => engine.now() >= due;
    this.tapNow(id);
    yield* this.wait_(0.1);
    this.pressed = false;
  }

  /** Wait as long as some beats of a deck last, whatever its needle does. */
  *beats(deck: DeckId, count: number): Script { yield* this.wait_((count * 60) / this.engine.bpm(deck)!); }

  *hold(id: string, ready: Wait): Script {
    yield* this.reach(id);
    const control = this.s.controls.get(id);
    if (!this.s.controls.visible(id)) throw new Error(`The hands reached for ${id}, which is not on the desk`);
    if (control.deck !== null) this.s.desk.activeDeck = control.deck;
    control.down();
    this.pressed = true;
    yield ready;
    control.up();
    this.pressed = false;
  }

  /** Hold something down with the other hand, by its command. `false` lets go. */
  hold2(script: string, deck: DeckId, on: boolean): void { if (on) this.s.desk.hold('other hand', script, deck); else this.s.desk.letGo('other hand'); }

  /** A hand on the record. `work` says how fast it moves right now, or null when it lets go. */
  *scratch(deck: DeckId, work: (seconds: number) => number | null): Script {
    const { engine } = this;
    yield* this.reach(`${deck + 1}.jog`);
    if (!engine.decks[deck].vinyl) yield* this.press(`${deck + 1}.vinyl`);
    this.at = `${deck + 1}.jog`;
    this.pressed = true;
    const start = engine.now();
    yield () => {
      const speed = work(engine.now() - start);
      if (speed === null) engine.scratchEnd(deck); else engine.scratch(deck, speed);
      return speed === null;
    };
    this.pressed = false;
  }

  /** Move a knob or fader there within some seconds. */
  *move(id: string, to: number, seconds: number): Script {
    yield* this.reach(id);
    const control = this.s.controls.get(id);
    if (!this.s.controls.visible(id)) throw new Error(`The hands reached for ${id}, which is not on the desk`);
    const from = control.get();
    const start = this.engine.now();
    this.pressed = true;
    if (seconds <= 0) control.set(to);
    else yield () => { const part = Math.min(1, (this.engine.now() - start) / seconds); control.set(from + (to - from) * part); return part >= 1; };
    this.pressed = false;
  }

  /** The same, measured in beats of a deck. */
  *glide(id: string, to: number, deck: DeckId, beats: number): Script { yield* this.move(id, to, (beats * 60) / this.engine.bpm(deck)!); }

  /** Pick a song in the list and put it on a deck. */
  *load(deck: DeckId, slug: string): Script { yield* this.loadId(deck, this.s.songFor(slug, deck)); }

  *loadId(deck: DeckId, id: string): Script {
    this.at = 'tracks';
    yield* this.wait_(this.manner.reach);
    this.s.desk.browse({ selected: id, search: '', list: null });
    yield* this.press(`${deck + 1}.load`);
    yield () => this.engine.decks[deck].track?.id === id && !this.s.desk.busy;
  }

  // ---- whole moves that many demos share

  /** Do it as often as the drill asks, and up to twice more when a try did not count. */
  *rounds(s: Stage, one: (round: number) => Script): Script {
    for (let i = 0; i < s.goal + 2; i++) {
      if (i >= s.goal) { const end = this.engine.now() + 5; yield () => s.result !== null || this.engine.now() >= end; }
      if (s.result) return;
      yield* one(i);
    }
  }

  /** The fader position at which only this deck is heard. */
  side(deck: DeckId): number { return deck === 0 ? 0 : 1; }

  /** Start the waiting deck so that it begins exactly on a line of the playing one. */
  *startOn(deck: DeckId, size: number, ahead = 2): Script {
    yield* this.pressOnLine(`${deck + 1}.play`, other(deck), size, ahead, AUDIO.startLead);
  }

  /** Close what is left of a beat error with small turns of the jog wheel, as the player does with the mouse wheel. */
  *tighten(deck: DeckId, withinMs: number, forSeconds: number): Script { yield* this.keep(deck, withinMs, (calm) => calm >= forSeconds); }

  /** The same for as long as it takes. `done` hears for how many seconds the beats have been together. */
  *keep(deck: DeckId, withinMs: number, done: (calm: number) => boolean): Script {
    const wheel = this.s.controls.get(`${deck + 1}.jog`);
    yield* this.reach(`${deck + 1}.jog`);
    const { track } = this.engine.decks[deck];
    let good = this.engine.now();
    let last = 0;
    yield () => {
      const now = this.engine.now();
      // The drill has already put on the next song.
      if (this.engine.decks[deck].track !== track) return true;
      const offset = this.engine.beatOffsetMs(deck);
      if (offset === null) return false;
      if (Math.abs(offset) > withinMs) {
        good = now;
        if (now - last > 0.12) { last = now; wheel.turn(Math.sign(-offset) * Math.max(1, Math.min(6, Math.round(Math.abs(offset) / 4)))); }
      }
      return done(now - good);
    };
  }
}
