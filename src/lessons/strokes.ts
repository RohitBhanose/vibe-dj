/** One movement of the record in one direction. Times are audio times. */
export interface Stroke {
  way: 1 | -1;
  from: number;
  to: number;
  /** Seconds of sound that went by under the needle. */
  length: number;
  /** Times the hand stood still on the way. */
  stops: number;
  /** Times the fader closed on the way. */
  cuts: number;
  /** Whether the room heard any of it. */
  heard: boolean;
}

/** Slower than this the record stands still, as far as an ear can tell. */
const STILL = 0.15;
/** A turn needs this much speed the other way, so that a trembling hand is not a scratch. */
const TURN = 0.25;
/** Shorter pauses are just a slow moment. */
const STOP_SECONDS = 0.05;

/** Turns the wavering speed of a hand on the record into strokes. */
export class Strokes {
  current: Stroke | null = null;
  onTurn: (time: number) => void = () => undefined;
  onStroke: (stroke: Stroke) => void = () => undefined;
  private last = { velocity: 0, time: 0 };
  private stillSince: number | null = null;
  private open = false;

  feed(velocity: number, time: number): void {
    const stroke = this.current;
    if (stroke) { stroke.length += Math.abs(this.last.velocity) * Math.max(0, time - this.last.time); stroke.to = time; }
    this.last = { velocity, time };
    if (Math.abs(velocity) < STILL) { this.stillSince ??= time; return; }
    const way = velocity > 0 ? 1 : -1;
    if (stroke && way === stroke.way) {
      if (this.stillSince !== null && time - this.stillSince >= STOP_SECONDS && stroke.length > 0.02) stroke.stops++;
      this.stillSince = null;
      return;
    }
    if (Math.abs(velocity) < TURN) return;
    this.stillSince = null;
    if (stroke) this.onStroke(stroke);
    this.current = { way, from: time, to: time, length: 0, stops: 0, cuts: 0, heard: this.open };
    if (stroke) this.onTurn(time);
  }

  /** The state of the fader, asked for many times a second. */
  fader(open: boolean): void {
    if (this.current) { if (this.open && !open) this.current.cuts++; if (open) this.current.heard = true; }
    this.open = open;
  }

  /** The hand left the record. */
  release(): void {
    const stroke = this.current;
    this.current = null;
    this.stillSince = null;
    if (stroke) this.onStroke(stroke);
  }
}
