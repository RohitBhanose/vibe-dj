import type { Engine } from '@/audio/engine';
import type { Library } from '@/desk/library';
import type { DeckSpan, Moment, Timeline, TransitionNote } from '@/shared/model';
import { clamp } from '@/shared/music';
import { MIX } from '@/shared/tuning';
import { DECKS, other, STEMS, type DeckId, type Technique } from '@/shared/types';
import { TECHNIQUE_NAMES, type Coach } from './coach';
import type { Judge, Transition } from './judge';

export interface Noted extends Transition { sentence: string }

/**
 * Remembers a whole mix: what played when, every transition with the coach's sentence, silences and clips.
 * Gigs are decided on it, recordings are replayed with it, and the crowd dances to it.
 */
export class MixLog {
  readonly transitions: Noted[] = [];
  readonly gaps: { from: number; seconds: number }[] = [];
  readonly clips: number[] = [];
  readonly tracks = new Set<string>();
  readonly techniques = new Set<Technique>();
  /** Times a voice of one song sang over the beat of the other for four bars. */
  mashups = 0;
  /** Extra moments, such as faults, from whoever runs the mix. */
  readonly moments: Moment[] = [];
  /** How much the floor likes it, 0 to 1. */
  energy = 0.45;
  /** Audio time of the last thing worth jumping for. */
  jumpAt = -100;
  startedAt: number | null = null;
  onNote: ((note: Noted) => void) | null = null;

  private readonly spans: DeckSpan[] = [];
  private readonly open: [DeckSpan | null, DeckSpan | null] = [null, null];
  private readonly heard = new Map<string, number>();
  private readonly offs: (() => void)[];
  private last = 0;
  private borrowed = 0;
  private borrowCounted = false;

  constructor(private readonly engine: Engine, private readonly judge: Judge, private readonly library: Library, private readonly coach: Coach) {
    this.last = engine.now();
    this.offs = [
      judge.on('transition', (t) => this.note(t)),
      judge.on('gap', (g) => { this.gaps.push(g); this.energy = Math.max(0.05, this.energy - 0.12 - g.seconds * 0.05); }),
      judge.on('clip', ({ time }) => { this.clips.push(time); }),
    ];
  }

  /** Clips come in bursts. One burst is one mistake, and one that goes on and on is counted again. */
  private get burstStarts(): number[] { const starts: number[] = []; for (const c of this.clips) if (c - (starts[starts.length - 1] ?? -99) > MIX.clipBurst) starts.push(c); return starts; }
  get bursts(): number { return this.burstStarts.length; }

  end(): void { for (const off of this.offs.splice(0)) off(); }

  private note(t: Transition): void {
    const noted: Noted = { ...t, sentence: this.coach.sentence(t) };
    this.transitions.push(noted);
    this.techniques.add(t.technique);
    this.energy = clamp(this.energy + (t.score - 55) / 220, 0.05, 1);
    if (t.score >= MIX.goodScore) this.jumpAt = this.engine.now();
    this.onNote?.(noted);
  }

  get average(): number { return this.transitions.length === 0 ? 0 : this.transitions.reduce((sum, t) => sum + t.score, 0) / this.transitions.length; }

  /** Mean of one skill over the transitions in which it could be measured. */
  skill(name: keyof Transition['scores']): number | null {
    const known = this.transitions.flatMap((t) => t.scores[name] ?? []);
    return known.length === 0 ? null : known.reduce((a, b) => a + b, 0) / known.length;
  }

  tick(): void {
    const { engine } = this;
    const now = engine.now();
    const dt = clamp(now - this.last, 0, 0.25);
    this.last = now;
    const look = this.judge.last;
    if (!look) return;
    let sound = false;
    for (const d of DECKS) {
      const { audible, trackId, bpm } = look.decks[d];
      const open = this.open[d];
      if (audible && trackId) {
        sound = true;
        this.startedAt ??= now;
        const title = this.library.get(trackId)?.title ?? '';
        if (open && open.title !== title) { open.to = now; this.open[d] = null; }
        if (!this.open[d]) { const span: DeckSpan = { deck: d, title, from: now, to: now, bpm: bpm ?? 0 }; this.open[d] = span; this.spans.push(span); }
        this.open[d]!.to = now;
        const seconds = (this.heard.get(trackId) ?? 0) + dt;
        this.heard.set(trackId, seconds);
        if (seconds >= MIX.trackSeconds) this.tracks.add(trackId);
      } else this.open[d] = null;
    }
    if (this.startedAt !== null) this.energy = clamp(this.energy + (sound ? (0.62 - this.energy) * 0.012 : -0.12) * dt, 0.04, 1);
    this.watchMashup(dt);
  }

  /** One song sings, the other one carries it without its own voice. */
  private watchMashup(dt: number): void {
    const look = this.judge.last!;
    const sings = (d: DeckId): boolean => { const { stems, hasStems } = this.engine.decks[d]; return hasStems && stems.vocal && STEMS.some((s) => s !== 'vocal' && !stems[s]); };
    const carries = (d: DeckId): boolean => { const { stems, hasStems } = this.engine.decks[d]; return hasStems && !stems.vocal && stems.drums; };
    const both = look.decks[0].audible && look.decks[1].audible;
    const on = both && DECKS.some((d) => sings(d) && carries(other(d))) && look.offsetMs !== null && Math.abs(look.offsetMs) <= MIX.mashupMs;
    if (!on) { if (!both || this.borrowed === 0) this.borrowCounted = false; this.borrowed = Math.max(0, this.borrowed - dt * 2); return; }
    this.borrowed += (dt * (look.decks[0].bpm ?? 120)) / 60;
    if (this.borrowed >= MIX.mashupBeats && !this.borrowCounted) { this.borrowCounted = true; this.mashups++; }
  }

  /** The mix as a timeline, in seconds from `zero`, the audio time at which the recording began. */
  timeline(zero: number): Timeline {
    const at = (time: number): number => Math.max(0, time - zero);
    const transitions = this.transitions.map((t): TransitionNote => ({ from: at(t.start), to: at(t.end), technique: t.technique, score: Math.round(t.score), sync: t.sync, sentence: t.sentence }));
    const moments: Moment[] = [
      ...this.transitions.filter((t) => t.score >= MIX.goodScore || t.score < MIX.badScore).map((t): Moment => ({
        time: at(t.start), kind: t.score >= MIX.goodScore ? 'good' : 'bad', title: `${TECHNIQUE_NAMES[t.technique]}, ${Math.round(t.score)} points`, detail: t.sentence,
      })),
      ...this.gaps.map((g): Moment => ({ time: at(g.from), kind: 'bad', title: `Silence, ${g.seconds.toFixed(1)} s`, detail: `The room heard nothing for ${g.seconds.toFixed(1)} seconds.` })),
      ...this.moments.map((m) => ({ ...m, time: at(m.time) })),
    ];
    for (const c of this.burstStarts) moments.push({ time: at(c), kind: 'bad', title: 'Clipping', detail: 'The sum of both decks was too loud and distorted. Turn down Gain or Master.' });
    const bpms = this.spans.map((s) => s.bpm).filter((b) => b > 0);
    const bpm = bpms.length > 0 ? bpms.reduce((a, b) => a + b, 0) / bpms.length : 120;
    return { spans: this.spans.map((s) => ({ ...s, from: at(s.from), to: at(s.to) })), moments: moments.sort((a, b) => a.time - b.time), transitions, barSeconds: 240 / bpm };
  }
}
