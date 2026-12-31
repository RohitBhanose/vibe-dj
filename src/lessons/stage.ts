import { phraseBeats, timeAt } from '@/shared/music';
import { OWN } from '@/shared/tuning';
import { DECKS, other, type DeckId, type StarLevel } from '@/shared/types';
import { Cast, practiceId, withStems } from './cast';
import { Scene, skillsAt, type Booth, type PutOptions } from './scene';
import type { Drill, Gauge, Play } from './types';
import type { Voice } from './voice';

/** One drill from the first press to the result. It runs on the audio clock, for the player, for the demo and for bots. */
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
  /** Beats from where a deck stands to the part the demo has to jump to. */
  jump = 32;
  /** A practice song never runs out while the player is still working, unless running out is the point. */
  endless = true;
  /** The mixes made here are meant as mixes, so they move the skill bars. */
  mixes = true;
  /** The hands are playing it for the player. What the hands change is put back at the end. */
  showing = false;
  private handlers: Play = {};
  /** A song of the player's was listened to and had no part for this drill. */
  private turnedDown = false;
  private timers: { at: number; run: () => void }[] = [];

  private readonly cast: Cast;

  constructor(booth: Booth, readonly drill: Drill, readonly stars: StarLevel, random?: () => number) {
    super(booth, random);
    // Where the player matches tempos by hand, the slider has to reach.
    const limit = drill.level <= 2 ? OWN.apart : drill.level === 5 || drill.id === '12.2' ? OWN.byHand : OWN.mix;
    const { deckSongs, songsFrom } = booth.desk.settings;
    this.cast = new Cast(booth.library, this.random, { limit, alone: drill.level <= 2, far: drill.far, calm: drill.calm }, { decks: deckSongs, from: songsFrom });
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

  /** Enough of the player's own songs have stems for the parts of this drill that need them. */
  get hasStems(): boolean {
    const parts = this.drill.practice?.stems?.length;
    return parts !== undefined && withStems(this.library).length >= parts;
  }

  /**
   * Put a song of the player's with stems on this deck, one in whose voice `find` finds what the drill needs, and say what it found.
   * Null when none of theirs will do. A song has to be on a deck before its voice is known, so only a few are tried.
   */
  async putOwn<T>(deck: DeckId, slug: string, find: (voice: Voice) => T | null): Promise<T | null> {
    let tries = 0;
    for (const { id, title } of this.cast.stemmedFor(slug, deck, this.engine.decks[other(deck)].track?.id ?? null)) {
      // What the player put there is not swapped without a word.
      const no = (): void => {
        this.turnedDown = true;
        if (id === this.desk.settings.deckSongs[deck]) this.say(`${title} has no part this drill can use, so another song plays.`);
      };
      const known = this.library.voice(id);
      if (known && find(known) === null) { no(); continue; }
      if (tries++ === 3) break;
      this.cast.take(slug, id);
      try { await this.putTrack(deck, id, { gain: this.cast.gain(slug, id, undefined) }); } catch (error) {
        this.cast.leave(slug);
        if (this.over || !this.cast.drop(id)) throw error;
        continue;
      }
      if (this.over) return null;
      const voice = this.engine.decks[deck].hasStems ? this.library.voice(id) : undefined;
      const found = voice ? find(voice) : null;
      if (found !== null) return found;
      this.cast.leave(slug);
      no();
    }
    return null;
  }

  /** Say why practice songs play although the player's have stems. */
  noPart(): void {
    if (this.turnedDown) this.say('Your songs with stems hold no part this drill can use, so it takes practice songs. Make stems of more songs on the Full desk.');
    else if (this.library.preferOwn && this.hasStems) this.say('No two of your songs with stems are close enough in tempo, so it takes practice songs.');
  }

  /**
   * A deck whose voice matters: the player's song with stems, standing on the beat that `find` gives, or else the practice song on
   * the beat where its voice is known to be. Returns the beat.
   */
  async putVoice(deck: DeckId, slug: string, find: (voice: Voice) => number | null, beat: number): Promise<number> {
    const own = this.hasStems ? await this.putOwn(deck, slug, find) : null;
    if (own === null) { this.noPart(); await this.put(deck, slug, { beat, known: true }); } else this.stand(deck, own);
    return own ?? beat;
  }

  /** The practice song nearest in tempo to the song on the other deck. */
  nearest(deck: DeckId): string | null { return this.cast.nearest(this.engine.decks[other(deck)].track?.id ?? ''); }

  async put(deck: DeckId, slug: string, options: PutOptions = {}): Promise<void> {
    for (;;) {
      const id = options.known ? practiceId(slug) : this.songFor(slug, deck);
      try { await this.putTrack(deck, id, { ...options, gain: this.cast.gain(slug, id, options.gain) }); return; } catch (error) {
        // One of the player's files may have moved. Another song takes its place.
        if (this.over || !this.cast.drop(id)) throw error;
      }
    }
  }
}
