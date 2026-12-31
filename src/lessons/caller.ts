import type { Stage } from './stage';

export interface CallPlan {
  /** What the coach can call. The index is what a hit has to match. */
  names: string[];
  /** Beats beside the bar line that still count. */
  limit: number;
  wrong(hit: number, called: number): string;
  /** Seconds between an answer and the next call. */
  rest?: number;
}

/** The coach names something, and it has to be played on the next bar line of deck 1. */
export class Caller {
  private called: { index: number; due: number } | null = null;
  private before = -1;

  constructor(private readonly s: Stage, private readonly plan: CallPlan) { this.call(); }

  private call(): void {
    const { s, plan } = this;
    const { engine } = s;
    const index = s.pick(plan.names.map((_, i) => i).filter((i) => i !== this.before));
    this.before = index;
    const beat = engine.beat(0)!;
    // Three beats or more to read it and to get there.
    const line = Math.ceil((beat + 3) / 4) * 4;
    this.called = { index, due: engine.now() + ((line - beat) * 60) / engine.bpm(0)! };
    s.call = plan.names[index]!;
    s.changed();
  }

  private rest(): void { this.called = null; this.s.call = null; if (!this.s.result) this.s.after(this.plan.rest ?? 1.2, () => this.call()); }
  private beats(time: number): number { return ((time - this.called!.due) * this.s.engine.bpm(0)!) / 60; }

  hit(index: number, time: number): void {
    if (!this.called) return;
    const { s, plan } = this;
    let off = this.beats(time);
    // The player may be quick enough for a bar line that came sooner than the coach reckoned with. That is the next one as well.
    if (off < -2) off += 4;
    if (index !== this.called.index) s.miss('wrong pad', plan.wrong(index, this.called.index));
    else if (Math.abs(off) > plan.limit) s.miss(off > 0 ? 'late' : 'early', `Right pad, ${Math.abs(off).toFixed(1)} beats too ${off > 0 ? 'late' : 'early'}. Press on the one, as the bar turns.`);
    else s.good(Math.abs(off) < 0.12 ? 'Dead on the one.' : 'Good hit.');
    this.rest();
  }

  tick(): void {
    if (!this.called || this.beats(this.s.engine.now()) <= this.plan.limit + 1.5) return;
    this.s.miss('late', 'The bar line went by. Have your finger on the pad before the bar ends.');
    this.rest();
  }
}
