import type { Gear } from '@/desk/gear';
import { clamp } from '@/shared/music';
import { CHAOS } from '@/shared/tuning';
import { DECKS, other, type DeckId } from '@/shared/types';
import type { Booth } from './scene';

export type FaultName = 'tempo' | 'bass' | 'filter' | 'eject' | 'loop' | 'echo' | 'preview' | 'wrong song';

/** A fault that has struck, and how to tell that he has dealt with it. */
export interface Fault {
  name: FaultName;
  deck: DeckId;
  /** What broke, and what helps. */
  what: string;
  how: string;
  /** Controls that repair it. */
  fix: string[];
  /** The slider position from which it was taken. */
  back?: number;
  at: number;
  until: number;
  fixed(): boolean;
  /** Put it right when he did not. */
  repair(): void;
  /** For faults that take a moment to unfold. */
  unfold?(seconds: number): void;
}

type Struck = Omit<Fault, 'name' | 'at' | 'until'>;
interface Kind { gear: Gear; can(b: Booth, room: DeckId): boolean; strike(b: Booth, room: DeckId, random: () => number): Struck }

const n = (deck: DeckId): number => deck + 1;
/** A fault in the song that plays is also survived by moving the room to the other deck. */
const left = (b: Booth, deck: DeckId): boolean => b.engine.level(deck) < 0.06 && b.engine.level(other(deck)) >= 0.06 && b.engine.decks[other(deck)].playing;
const waits = (b: Booth, room: DeckId): boolean => { const next = b.engine.decks[other(room)]; return next.track !== null && !next.playing && !b.desk.busy; };

const KINDS: Record<FaultName, Kind> = {
  tempo: {
    gear: 'pitch', can: (b, room) => !b.engine.decks[room].sync,
    strike({ engine, ...b }, room) {
      const before = engine.decks[room].pitch;
      const range = engine.decks[room].pitchRange;
      const jump = before + 5 <= range ? 5 : -5;
      const sync = engine.decks[other(room)].sync;
      engine.setPitch(room, before + jump);
      return {
        deck: room, what: `The tempo of deck ${n(room)} jumped by 5%.`, how: 'Move its tempo slider back, gently.', fix: [`${n(room)}.pitch`], back: 0.5 + before / range / 2,
        fixed: () => Math.abs(engine.decks[room].pitch - before) < CHAOS.tempoBack || left({ engine, ...b }, room),
        repair: () => { engine.setPitch(room, before); if (sync) engine.setSync(other(room), true); },
      };
    },
  },
  bass: {
    gear: 'low', can: (b, room) => b.engine.decks[room].knobs.low > 0.4 && !b.judge.running,
    strike(b, room) {
      b.engine.setKnob(room, 'low', 0);
      return { deck: room, what: `The bass of deck ${n(room)} is gone.`, how: 'Double-click its Low knob.', fix: [`${n(room)}.low`], fixed: () => b.engine.decks[room].knobs.low > 0.36 || left(b, room), repair: () => b.engine.setKnob(room, 'low', 0.5) };
    },
  },
  filter: {
    gear: 'filter', can: (b, room) => Math.abs(b.engine.decks[room].knobs.filter - 0.5) < 0.05 && !b.judge.running,
    strike(b, room, random) {
      const goal = random() < 0.5 ? 0.06 : 0.9;
      let done = false;
      return {
        deck: room, what: `The filter of deck ${n(room)} is sliding shut.`, how: 'Double-click the Filter knob.', fix: [`${n(room)}.filter`],
        fixed: () => (done && Math.abs(b.engine.decks[room].knobs.filter - 0.5) < 0.08) || left(b, room),
        repair: () => b.engine.setKnob(room, 'filter', 0.5),
        unfold(seconds) {
          if (done) return;
          b.engine.setKnob(room, 'filter', 0.5 + (goal - 0.5) * clamp(seconds / 1.5, 0, 1));
          if (seconds >= 1.5) done = true;
        },
      };
    },
  },
  eject: {
    gear: 'load', can: waits,
    strike(b, room) {
      const next = other(room);
      const lost = b.engine.decks[next].track!;
      b.engine.eject(next);
      return { deck: next, what: `${lost.title} fell off deck ${n(next)}.`, how: 'Load a song again before this one ends.', fix: ['tracks', `${n(next)}.load`], fixed: () => b.engine.decks[next].track !== null, repair: () => { void b.desk.load(next, lost.id, { force: true }); } };
    },
  },
  loop: {
    gear: 'loop', can: (b, room) => b.engine.decks[room].loop === null,
    strike(b, room) {
      b.engine.loop(room, 2);
      return { deck: room, what: `Deck ${n(room)} is stuck in a loop of 2 beats.`, how: 'Press Loop to let it go.', fix: [`${n(room)}.loop`], fixed: () => b.engine.decks[room].loop === null || left(b, room), repair: () => b.engine.loopOff(room) };
    },
  },
  echo: {
    gear: 'effect', can: (b, room) => !b.engine.decks[room].effect.on,
    strike(b, room) {
      b.engine.setEffect(room, { name: 'echo', on: true, amount: 0.85, length: 0.75 });
      return { deck: room, what: `Echo is stuck on deck ${n(room)}.`, how: 'Press Echo to switch it off.', fix: [`${n(room)}.fx-echo`], fixed: () => !b.engine.decks[room].effect.on || left(b, room), repair: () => b.engine.setEffect(room, { on: false }) };
    },
  },
  preview: {
    gear: 'preview', can: (b) => b.engine.output !== 'speakers' && b.engine.previewLevel > 0.3,
    strike(b, room) {
      const before = b.engine.previewLevel;
      b.engine.setPreviewLevel(0);
      return { deck: other(room), what: 'Your preview ear went silent.', how: 'Turn up the Preview knob in the middle.', fix: ['preview'], fixed: () => b.engine.previewLevel > 0.3, repair: () => b.engine.setPreviewLevel(before) };
    },
  },
  'wrong song': {
    gear: 'load', can: (b, room) => waits(b, room) && wrongFor(b, room).length > 0,
    strike(b, room, random) {
      const next = other(room);
      const right = b.engine.decks[next].track!;
      const choices = wrongFor(b, room);
      const wrong = choices[Math.floor(random() * choices.length)]!;
      let landed = false;
      void b.desk.load(next, wrong, { force: true }).then(() => { landed = true; });
      const title = b.library.get(wrong)?.title ?? 'Another song';
      return {
        deck: next, what: `${title} landed on deck ${n(next)}. That was not your plan.`, how: `Load ${right.title} again, or something that fits.`, fix: ['tracks', `${n(next)}.load`],
        fixed: () => landed && !b.desk.busy && b.engine.decks[next].track !== null && b.engine.decks[next].track.id !== wrong,
        repair: () => { void b.desk.load(next, right.id, { force: true }); },
      };
    },
  },
};
export const FAULTS = Object.keys(KINDS) as FaultName[];

/** Songs that are on neither deck and can be put on one at once. */
function wrongFor(b: Booth, room: DeckId): string[] {
  const on = DECKS.map((d) => b.engine.decks[d].track?.id);
  return [...b.library.tracks.values()].filter((t) => t.source.startsWith('practice:') && t.analysis && !on.includes(t.id) && t.id !== on[room]).map((t) => t.id);
}

export interface ChaosHooks {
  strike?(f: Fault): void;
  /** Half of the time has gone and it is still broken. */
  hint?(f: Fault): void;
  saved?(f: Fault, seconds: number): void;
  lost?(f: Fault): void;
}

/** Things that go wrong on a real night, one at a time, each to be put right within eight bars. */
export class Chaos {
  current: Fault | null = null;
  saved = 0;
  lost = 0;
  private nextAt: number | null = null;
  private hinted = false;
  private readonly recent: FaultName[] = [];

  constructor(private readonly booth: Booth, private readonly hooks: ChaosHooks = {}, private readonly random: () => number = Math.random, private readonly pause: readonly [number, number] = CHAOS.pause) {}

  private get room(): DeckId | null {
    const { engine, judge } = this.booth;
    const at = judge.current;
    if (at === null) return null;
    // Not while a song is on its way out. Two hands are busy enough then.
    const { playing, mode, echoOut } = engine.decks[at];
    return playing && mode === 'normal' && !echoOut && engine.level(at) > 0.06 ? at : null;
  }

  private plan(): void { this.nextAt = this.booth.engine.now() + this.pause[0] + this.random() * (this.pause[1] - this.pause[0]); }

  tick(): void {
    const { engine } = this.booth;
    if (engine.sandbox) return;
    const now = engine.now();
    const f = this.current;
    if (f) {
      f.unfold?.(now - f.at);
      if (f.fixed()) { this.current = null; this.saved++; this.plan(); this.hooks.saved?.(f, now - f.at); } else if (now >= f.until) { this.current = null; this.lost++; f.repair(); this.plan(); this.hooks.lost?.(f); } else if (!this.hinted && now > (f.at + f.until) / 2) { this.hinted = true; this.hooks.hint?.(f); }
      return;
    }
    if (this.room === null) return;
    if (this.nextAt === null) { this.plan(); return; }
    if (now >= this.nextAt) this.strike();
  }

  /** The faults that can strike now. The last few wait their turn. */
  private possible(room: DeckId): FaultName[] {
    const all = FAULTS.filter((f) => this.booth.desk.can(KINDS[f].gear) && KINDS[f].can(this.booth, room));
    const fresh = all.filter((f) => !this.recent.includes(f));
    return fresh.length > 0 ? fresh : all;
  }

  strike(name?: FaultName): Fault | null {
    const { room } = this;
    if (room === null || this.current) return null;
    const choices = this.possible(room);
    const pick = name ?? choices[Math.floor(this.random() * choices.length)];
    if (!pick) return null;
    const { engine } = this.booth;
    const at = engine.now();
    // Read before the fault strikes, because one of them changes the tempo.
    const until = at + (CHAOS.bars * (engine.grid(room)?.beatsPerBar ?? 4) * 60) / (engine.bpm(room) ?? 120);
    this.current = { ...KINDS[pick].strike(this.booth, room, this.random), name: pick, at, until };
    this.hinted = false;
    this.recent.push(pick);
    if (this.recent.length > 4) this.recent.shift();
    this.hooks.strike?.(this.current);
    return this.current;
  }

  /** Leave the desk as if nothing had happened. */
  end(): void { this.current?.repair(); this.current = null; }
}
