import type { Engine } from '@/audio/engine';
import type { Controls } from '@/desk/controls';
import type { Desk, Tone } from '@/desk/desk';
import type { Library } from '@/desk/library';
import type { Judge } from '@/judge/judge';
import { phraseBeats, timeAt } from '@/shared/music';
import { DECKS, SKILLS, type DeckId, type Skill, type StarLevel } from '@/shared/types';
import type { Drill, Gauge, Play } from './types';

/** The parts of the app a lesson works with. The tests build the same thing without a screen. */
export interface Booth { desk: Desk; engine: Engine; controls: Controls; library: Library; judge: Judge }

export interface Result { passed: boolean; code: string; text: string }
export interface PutOptions {
  /** Beat at which the song stands and to which Cue returns. */
  beat?: number;
  play?: boolean;
  /** Set the tempo to that of the other deck. */
  match?: boolean;
  gain?: number;
}

/** He is only judged on what his desk already lets him control. */
export const skillsAt = (level: number): Set<Skill> => new Set(level >= 4 ? SKILLS : (['beatmatch', 'tempo', 'phrasing', 'flow'] as Skill[]));

export const practiceId = (slug: string): string => `practice-${slug}`;

/** One drill from the first press to the result. It runs on the audio clock, for him, for the demo and for bots. */
export class Stage {
  step = 0;
  count = 0;
  goal = 1;
  misses = 0;
  allowed = 3;
  line: { text: string; tone: Tone } | null = null;
  /** Something to answer to right now, such as "Cue 3". */
  call: string | null = null;
  choices: string[] = [];
  gauge: Gauge | null = null;
  result: Result | null = null;
  ready = false;
  problem: string | null = null;
  /** A practice song never runs out while he is still working, unless running out is the point. */
  endless = true;
  version = 0;

  readonly desk: Desk;
  readonly engine: Engine;
  readonly controls: Controls;
  readonly library: Library;
  readonly judge: Judge;
  private handlers: Play = {};
  private timers: { at: number; run: () => void }[] = [];
  private readonly offs: (() => void)[] = [];
  private readonly listeners = new Set<() => void>();
  private over = false;

  constructor(readonly booth: Booth, readonly drill: Drill, readonly stars: StarLevel, readonly random: () => number = Math.random) {
    ({ desk: this.desk, engine: this.engine, controls: this.controls, library: this.library, judge: this.judge } = booth);
  }

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  changed(): void { this.version++; for (const l of this.listeners) l(); }

  async begin(): Promise<void> {
    const { desk, engine, judge, drill, stars } = this;
    desk.clear();
    desk.setGear(drill.level, drill.hide?.(stars) ?? []);
    judge.reset();
    judge.skills = skillsAt(drill.level);
    try { this.handlers = await drill.play(this); } catch (error) {
      if (this.over) return;
      this.problem = error instanceof Error ? error.message : String(error);
      this.changed();
      return;
    }
    if (this.over) return;
    const h = this.handlers;
    const live = <T>(run: ((event: T) => void) | undefined) => (event: T): void => { if (!this.result) run?.call(h, event); };
    this.offs.push(
      judge.on('transition', live(h.transition)), judge.on('gap', live(h.gap)), judge.on('clip', live(h.clip)),
      engine.on('act', live(h.act)), engine.on('load', live(h.load)), engine.on('sample', live(h.sample)), engine.on('scratch', live(h.scratch)),
    );
    const use = (source: string, script: string, deck: DeckId): void => { if (!this.result) h.use?.(source, script, deck); };
    desk.uses.add(use);
    this.offs.push(() => { desk.uses.delete(use); });
    this.ready = true;
    this.changed();
  }

  /** Stop listening. The desk keeps whatever is playing until the next drill clears it. */
  end(): void { this.over = true; for (const off of this.offs.splice(0)) off(); this.timers = []; }

  tick(): void {
    if (!this.ready || this.over) return;
    const now = this.engine.now();
    if (this.endless) this.keepPlaying();
    if (this.result) return;
    for (const timer of this.timers.filter((t) => t.at <= now)) { this.timers.splice(this.timers.indexOf(timer), 1); timer.run(); if (this.result) return; }
    this.handlers.tick?.();
  }

  tap(time: number): void { if (this.ready && !this.result) this.handlers.tap?.(time); }
  choose(index: number): void { if (this.ready && !this.result && index < this.choices.length) this.handlers.choose?.(index); }

  /** From the start of the outro back to the drop, on the beat and on the phrase, so nobody hears the seam. */
  private keepPlaying(): void {
    for (const deck of DECKS) {
      const { playing, loop, track, mode } = this.engine.decks[deck];
      const grid = this.engine.grid(deck);
      if (!playing || loop || !track || !grid || mode !== 'normal' || this.judge.running) continue;
      const phrase = phraseBeats(grid);
      const length = Math.floor(((track.duration - timeAt(grid, 0)) * grid.bpm) / 60 / phrase);
      if (length >= 6 && this.engine.beat(deck)! >= (length - 1) * phrase) this.engine.beatjump(deck, -3 * phrase);
    }
  }

  // ---- what drills use

  by<T>(one: T, two: T, three: T): T { return this.stars === 1 ? one : this.stars === 2 ? two : three; }

  after(seconds: number, run: () => void): void { this.timers.push({ at: this.engine.now() + seconds, run }); }

  say(text: string, tone: Tone = 'info'): void { this.line = { text, tone }; this.changed(); }

  at(step: number): void { if (this.step !== step) { this.step = step; this.changed(); } }

  aimFor(goal: number, allowed: number): void { this.goal = goal; this.allowed = allowed; }

  /** One of the things to do is done. The last one passes the drill. */
  good(text: string): void {
    this.count++;
    this.say(text, 'good');
    if (this.count >= this.goal) this.pass(text);
  }

  /** A mistake with its reason. One more than allowed ends the try. */
  miss(code: string, text: string): void {
    this.misses++;
    this.say(text, 'warn');
    if (this.misses > this.allowed) this.fail(code, text);
  }

  pass(text: string): void { this.finish({ passed: true, code: 'passed', text }); }
  fail(code: string, text: string): void { this.finish({ passed: false, code, text }); }
  private finish(result: Result): void {
    if (this.result) return;
    this.result = result;
    this.call = null;
    this.gauge = null;
    this.choices = [];
    this.changed();
  }

  /** Puts a practice song on a deck as it comes out of its sleeve: no cues, flat mixer. */
  async put(deck: DeckId, slug: string, options: PutOptions = {}): Promise<void> {
    await this.putTrack(deck, practiceId(slug), options);
  }

  async putTrack(deck: DeckId, id: string, { beat = 0, play = false, match = false, gain }: PutOptions = {}): Promise<void> {
    const { engine, desk, library } = this;
    if (!(await library.ready(id))) throw new Error('A practice song is missing. Close the app and open it again to make it new.');
    if (this.over) return;
    engine.eject(deck);
    engine.resetDeck(deck);
    if (!(await desk.load(deck, id, { force: true, fresh: true }))) throw new Error('A practice song could not be loaded. Try the drill again.');
    if (this.over) return;
    if (beat !== 0) { const time = timeAt(engine.grid(deck)!, beat); engine.seek(deck, time); engine.setCue(deck, time); }
    if (gain !== undefined) engine.setKnob(deck, 'gain', gain);
    if (match) engine.matchBpm(deck);
    if (play) engine.play(deck);
  }

  /** The deck the room is listening to. */
  get room(): DeckId { return this.judge.current ?? (this.engine.level(1) > this.engine.level(0) ? 1 : 0); }

  pick<T>(list: readonly T[]): T { return list[Math.floor(this.random() * list.length)]!; }
  shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
    return out;
  }
}
