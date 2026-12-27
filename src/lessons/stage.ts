import { phraseBeats, timeAt } from '@/shared/music';
import { OWN } from '@/shared/tuning';
import { DECKS, other, type DeckId, type StarLevel } from '@/shared/types';
import { Cast, practiceId } from './cast';
import { Scene, skillsAt, type Booth, type PutOptions } from './scene';
import type { Drill, Gauge, Play } from './types';

/** One drill from the first press to the result. It runs on the audio clock, for him, for the demo and for bots. */
export class Stage extends Scene {
  step = 0;
  count = 0;
  goal = 1;
  misses = 0;
  allowed = 3;
  /** Something to answer to right now, such as "Cue 3". */
  call: string | null = null;
  choices: string[] = [];
  gauge: Gauge | null = null;
  /** The deck the current step is about, when it is not simply the one that waits. */
  focus: DeckId | null = null;
  /** A practice song never runs out while he is still working, unless running out is the point. */
  endless = true;
  /** The mixes made here are meant as mixes, so they move the skill bars. */
  mixes = true;
  /** The hands are playing it for him. What they change is put back at the end. */
  showing = false;
  private handlers: Play = {};
  private timers: { at: number; run: () => void }[] = [];

  private readonly cast: Cast;

  constructor(booth: Booth, readonly drill: Drill, readonly stars: StarLevel, random?: () => number) {
    super(booth, random);
    // Where he matches tempos by hand, the slider has to reach.
    const limit = drill.level <= 2 ? OWN.apart : drill.level === 5 || drill.id === '12.2' ? OWN.byHand : OWN.mix;
    const { deckSongs, songsFrom } = booth.desk.settings;
    this.cast = new Cast(booth.library, this.random, { limit, alone: drill.level <= 2, far: drill.far }, { decks: deckSongs, from: songsFrom });
  }

  async begin(): Promise<void> {
    const { desk, engine, judge, drill, stars } = this;
    desk.clear();
    desk.setGear(drill.level, drill.hide?.(stars) ?? []);
    judge.reset();
    judge.skills = skillsAt(drill.level);
    if (drill.songs) this.needSongs(drill.songs);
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

  override end(): void { super.end(); this.timers = []; }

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

  pass(text: string): void { this.close(true, 'passed', text); }
  fail(code: string, text: string): void { this.close(false, code, text); }
  private close(passed: boolean, code: string, text: string): void {
    if (this.result) return;
    this.call = null;
    this.gauge = null;
    this.choices = [];
    this.finish({ passed, code, text });
  }

  override songFor(slug: string, deck: DeckId): string {
    return this.drill.practice?.all ? practiceId(slug) : this.cast.id(slug, deck, this.engine.decks[other(deck)].track?.id ?? null);
  }

  async put(deck: DeckId, slug: string, options: PutOptions = {}): Promise<void> {
    for (;;) {
      const id = options.known ? practiceId(slug) : this.songFor(slug, deck);
      try { await this.putTrack(deck, id, { ...options, gain: this.cast.gain(slug, id, options.gain) }); return; } catch (error) {
        // One of his files may have moved. Another song takes its place.
        if (this.over || !this.cast.drop(id)) throw error;
      }
    }
  }
}
