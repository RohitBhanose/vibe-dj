import type { Transition, JudgeEvents } from '@/judge/judge';
import type { EngineEvents } from '@/audio/engine';
import type { Gear } from '@/desk/gear';
import type { DeckId, Skill, StarLevel } from '@/shared/types';
import type { Hands, Script } from './hands';
import type { Stage } from './stage';

export interface Step {
  text: string;
  /** Controls that glow at 1 star while this step is on. */
  on?: string[] | ((s: Stage) => string[]);
}

/** What a drill listens to while it runs. Everything is optional. */
export interface Play {
  tick?(): void;
  /** Space, with the time at which the player heard what they tapped to. */
  tap?(time: number): void;
  transition?(t: Transition): void;
  gap?(g: JudgeEvents['gap']): void;
  clip?(): void;
  act?(a: EngineEvents['act']): void;
  load?(e: EngineEvents['load']): void;
  sample?(e: EngineEvents['sample']): void;
  scratch?(e: EngineEvents['scratch']): void;
  use?(source: string, script: string, deck: DeckId): void;
  choose?(index: number): void;
}

export interface Drill {
  /** Level and number, such as 4.2. Progress is kept under this name. */
  id: string;
  level: number;
  title: string;
  /** Why it is worth learning, 25 words at most. */
  why: string;
  /** What has to be done, with the numbers of this star level. */
  aim(stars: StarLevel): string;
  steps: Step[];
  /** The skill bars it trains, for picking warm-ups. */
  skills: Skill[];
  /** A way of moving from song to song, or another move that can be shown. */
  technique?: boolean;
  /** Not needed to complete the level. */
  optional?: boolean;
  /** It is about the songs: lists and details stand beside the track list. */
  library?: boolean;
  /**
   * Why it plays practice songs even when the player has their own. `all` when none of its songs can be theirs.
   * `stems` names the decks whose songs can be the player's once as many of their songs have stems.
   */
  practice?: { why: string; all: boolean; stems?: DeckId[] };
  /** The most beats a minute a song should have, when the app picks it for the player. */
  calm?: number;
  /** The parts of a slow and a fast song, when it needs two that no blend could join. */
  far?: [slow: string, fast: string];
  /** How many different songs have to be in the list. */
  songs?: number;
  hide?(stars: StarLevel): Gear[];
  play(s: Stage): Promise<Play>;
  /** Plays the drill with the real controls. It is what "Watch me" shows and what the good bot does. */
  demo?(h: Hands, s: Stage): Script;
}

/** A number the player should bring into a window, shown as a needle at 1 star. */
export interface Gauge {
  label: string;
  unit: string;
  /** Half the width of the window that counts, and of the whole scale. */
  within: number;
  range: number;
  digits: number;
  read(): number | null;
  /** What the left and the right side mean. */
  ends: [string, string];
}
