import type { Engine } from '@/audio/engine';
import type { Controls } from '@/desk/controls';
import type { Desk, Tone } from '@/desk/desk';
import type { Library } from '@/desk/library';
import type { Judge } from '@/judge/judge';
import { tempoGap, timeAt } from '@/shared/music';
import { other, SKILLS, type DeckId, type Skill } from '@/shared/types';
import { practiceId } from './cast';

/** The parts of the app a lesson or a gig works with. The tests build the same thing without a screen. */
export interface Booth { desk: Desk; engine: Engine; controls: Controls; library: Library; judge: Judge }

export interface Result { passed: boolean; code: string; text: string }
export interface PutOptions {
  /** Beat at which the song stands and to which Cue returns. */
  beat?: number;
  play?: boolean;
  /** Set the tempo to that of the other deck. */
  match?: boolean;
  gain?: number;
  /** The drill has to know what happens inside the song, so it takes the practice song. */
  known?: boolean;
}

/** The player is only judged on what their desk already lets them control. */
export const skillsAt = (level: number): Set<Skill> => new Set(level >= 4 ? SKILLS : (['beatmatch', 'tempo', 'phrasing', 'flow'] as Skill[]));

/** What a drill and a gig have in common: the booth, something to say, and an end. */
export abstract class Scene {
  line: { text: string; tone: Tone } | null = null;
  result: Result | null = null;
  ready = false;
  problem: string | null = null;
  /** The drill is changing the songs. Hands wait. */
  changing = false;
  version = 0;
  readonly desk: Desk;
  readonly engine: Engine;
  readonly controls: Controls;
  readonly library: Library;
  readonly judge: Judge;
  protected over = false;
  protected readonly offs: (() => void)[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(readonly booth: Booth, readonly random: () => number = Math.random) {
    ({ desk: this.desk, engine: this.engine, controls: this.controls, library: this.library, judge: this.judge } = booth);
  }

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  changed(): void { this.version++; for (const l of this.listeners) l(); }

  abstract begin(): Promise<void>;
  abstract tick(): void;

  /** Stop listening. The desk keeps whatever is playing until the next scene clears it. */
  end(): void { this.over = true; for (const off of this.offs.splice(0)) off(); }

  /** Practice songs join the list for as long as the player's own are too few for this. */
  protected needSongs(count: number): void { this.library.ask(count); this.offs.push(() => this.library.ask(0)); }

  /** Put something back when this is over, however it ends. */
  atEnd(run: () => void): void { this.offs.push(run); }

  say(text: string, tone: Tone = 'info'): void { this.line = { text, tone }; this.changed(); }

  protected finish(result: Result): void {
    if (this.result) return;
    this.result = result;
    this.changed();
  }

  /** The song that plays this part here. */
  songFor(slug: string, _deck: DeckId): string { return practiceId(slug); }

  /** The deck the room is listening to. */
  get room(): DeckId { return this.judge.current ?? (this.engine.level(1) > this.engine.level(0) ? 1 : 0); }

  /** Puts a song on a deck as it comes out of its sleeve: no cues, flat mixer. */
  async putTrack(deck: DeckId, id: string, { beat = 0, play = false, match = false, gain }: PutOptions = {}): Promise<void> {
    const { engine, desk, library } = this;
    if (!(await library.ready(id))) throw new Error('A song is missing. Close the app and open it again.');
    if (this.over) return;
    engine.eject(deck);
    engine.resetDeck(deck);
    if (!(await desk.load(deck, id, { force: true, fresh: true }))) throw new Error('A song could not be loaded. Try the drill again.');
    if (this.over) return;
    if (beat !== 0) this.stand(deck, beat);
    if (gain !== undefined) engine.setKnob(deck, 'gain', gain);
    if (match) engine.matchBpm(deck);
    this.reach(deck);
    if (play) engine.play(deck);
  }

  /** Put the needle and the cue of a waiting deck on a beat. */
  stand(deck: DeckId, beat: number): void {
    const time = timeAt(this.engine.grid(deck)!, beat);
    this.engine.seek(deck, time);
    this.engine.setCue(deck, time);
  }

  /** Two songs of the player's own choice may lie far apart. The tempo slider of this deck has to reach that far as well. */
  reach(deck: DeckId): void {
    const { engine } = this;
    const [mine, next] = [engine.decks[deck].track, engine.decks[other(deck)].track];
    if (!mine || !next || (mine.id.startsWith('practice-') && next.id.startsWith('practice-'))) return;
    const gap = tempoGap(engine.grid(deck)?.bpm ?? 1, engine.bpm(other(deck)) ?? 1) * 100;
    if (gap > engine.decks[deck].pitchRange) engine.setPitchRange(deck, gap > 16 ? 50 : 16);
  }

  pick<T>(list: readonly T[]): T { return list[Math.floor(this.random() * list.length)]!; }
  shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
    return out;
  }
}
