import type { Engine } from '@/audio/engine';
import { filterSetting } from '@/shared/curves';
import { clamp, matchRate, phraseBeats, wrap } from '@/shared/music';
import { JUDGE, TECHNIQUE } from '@/shared/tuning';
import { DECKS, other, SKILLS, STEMS, type DeckId, type Skill, type Technique } from '@/shared/types';

/** One deck at one moment. All values of a snapshot belong to the same audio time. */
export interface DeckLook {
  playing: boolean;
  audible: boolean;
  level: number;
  position: number;
  beat: number | null;
  bpm: number | null;
  loudness: number;
  bass: number;
  /** -1 closed low-pass, 1 closed high-pass. */
  filter: number;
  loop: number | null;
  /** Moving at its own steady speed, not under a hand, spinning or braking. */
  steady: boolean;
  sync: boolean;
  stemsOut: string;
  trackId: string | null;
  tail: boolean;
  echo: boolean;
}
export interface Snapshot { time: number; decks: [DeckLook, DeckLook]; offsetMs: number | null }

export interface Measures {
  /** Mean absolute beat offset in ms, and the signed mean: positive means the new song was early. */
  offsetMs: number | null;
  signedMs: number | null;
  /** Difference in tempo as a part of the tempo. Positive means the new song was faster. */
  tempoGap: number | null;
  /** How many beats the phrases are apart, 0 to half a phrase. Positive means the new song came in too soon. */
  phraseBeats: number | null;
  phraseLength: number;
  bassBeats: number | null;
  /** New song minus old song in dB. */
  loudnessDb: number | null;
  silence: number;
  /** Mixes begun and taken back since the last finished one. */
  abandoned: number;
  overlapBeats: number;
  /** Beats in a bar of the old and the new song. */
  bars: [number, number] | null;
  /** Beats between the bass handing over and the nearest bar line. */
  swapBeats: number | null;
}

export interface Transition {
  from: DeckId;
  to: DeckId;
  fromTrack: string | null;
  toTrack: string | null;
  start: number;
  end: number;
  technique: Technique;
  measures: Measures;
  scores: Record<Skill, number | null>;
  score: number;
  sync: boolean;
}

export interface JudgeEvents {
  transition: Transition;
  /** Both decks went silent. Sent when the sound comes back, or once when it has lasted long. */
  gap: { from: number; seconds: number };
  clip: { time: number };
}

const line = (value: number, perfect: number, zero: number): number => clamp(((zero - value) / (zero - perfect)) * 100, 0, 100);

/** How well the phrases fit: exact, half or a quarter of a phrase out, any bar line, or nowhere. */
export function phraseScore(error: number, phrase: number, bar: number): number {
  const { exactBeats, half, quarter, bar: onBar } = JUDGE.phrasing;
  const near = (target: number): boolean => Math.abs(Math.abs(error) - target) <= exactBeats;
  if (near(0)) return 100;
  if (near(phrase / 2)) return half;
  if (near(phrase / 4)) return quarter;
  return Math.abs(wrap(error, bar)) <= exactBeats ? onBar : 0;
}

export function scoresOf(m: Measures, bar: number): Record<Skill, number | null> {
  const J = JUDGE;
  return {
    beatmatch: m.offsetMs === null ? null : line(m.offsetMs, J.beatmatch.perfectMs, J.beatmatch.zeroMs),
    tempo: m.tempoGap === null ? null : line(Math.abs(m.tempoGap), J.tempo.perfect, J.tempo.zero),
    phrasing: m.phraseBeats === null ? null : phraseScore(m.phraseBeats, m.phraseLength, bar),
    bass: m.bassBeats === null ? null : line(m.bassBeats, J.bass.perfectBeats, J.bass.zeroBeats),
    loudness: m.loudnessDb === null ? null : line(Math.abs(m.loudnessDb), J.loudness.perfectDb, J.loudness.zeroDb),
    flow: clamp(line(m.silence <= J.gapSeconds ? 0 : m.silence, 0, J.flow.zeroSeconds) - m.abandoned * J.flow.abandonedPenalty, 0, 100),
  };
}

/** What a blend has gathered so far. */
interface Running {
  from: DeckId;
  to: DeckId;
  fromTrack: string | null;
  start: number;
  silence: number;
  phrase: { error: number; length: number; bar: number } | null;
  tempoGap: number | null;
  offsets: number;
  signed: number;
  offsetCount: number;
  loudness: number;
  loudnessCount: number;
  bassBeats: number;
  overlapBeats: number;
  sync: boolean;
  swapBeats: number | null;
  history: { time: number; beat: number; barPhase: number; looks: [DeckLook, DeckLook] }[];
}

/** Watches both decks 40 times a second and turns what happens into transitions. It never looks at which songs they are. */
export class Judge {
  /** Skills the player has the controls for. The others are not measured against the player. */
  skills = new Set<Skill>(SKILLS);
  current: DeckId | null = null;
  running: Running | null = null;
  last: Snapshot | null = null;
  private aloneSince = 0;
  private silentSince: number | null = null;
  private heardLast = 0;
  private currentTrack: string | null = null;
  private readonly acts: { deck: DeckId; name: string; time: number }[] = [];
  private tempoTrail: { time: number; bpm: number; beat: number }[] = [];
  private readonly loops: [{ since: number; beats: number } | null, { since: number; beats: number } | null] = [null, null];
  private readonly listeners: { [K in keyof JudgeEvents]: Set<(event: JudgeEvents[K]) => void> } = { transition: new Set(), gap: new Set(), clip: new Set() };
  private clips = 0;
  private abandoned = 0;

  constructor(private readonly engine: Engine) {
    engine.on('act', ({ deck, name, time }) => { this.acts.push({ deck, name, time }); if (this.acts.length > 60) this.acts.shift(); });
    this.clips = engine.clips;
  }

  on<K extends keyof JudgeEvents>(name: K, listener: (event: JudgeEvents[K]) => void): () => void {
    const set = this.listeners[name] as Set<(event: JudgeEvents[K]) => void>;
    set.add(listener);
    return () => { set.delete(listener); };
  }
  private emit<K extends keyof JudgeEvents>(name: K, event: JudgeEvents[K]): void { for (const l of this.listeners[name] as Set<(event: JudgeEvents[K]) => void>) l(event); }

  reset(): void {
    this.current = null; this.running = null; this.last = null; this.silentSince = null; this.currentTrack = null;
    this.acts.length = 0; this.tempoTrail = []; this.loops[0] = this.loops[1] = null; this.clips = this.engine.clips; this.abandoned = 0;
  }

  look(time = this.engine.now()): Snapshot {
    const { engine } = this;
    const decks = DECKS.map((id): DeckLook => {
      const d = engine.decks[id];
      const level = engine.level(id);
      const { lowpass, highpass } = filterSetting(d.knobs.filter);
      const closed = highpass > 20 ? Math.log(highpass / 20) / Math.log(5500 / 20) : -Math.log(20000 / lowpass) / Math.log(20000 / 110);
      return {
        playing: d.playing, level, audible: d.playing && !d.echoOut && d.mode !== 'brake' && d.mode !== 'spin' && level > JUDGE.audibleLevel && engine.stemsOn(id),
        position: engine.position(id, time), beat: engine.beat(id, time), bpm: engine.bpm(id, time), loudness: engine.loudness(id), bass: engine.bassOpen(id) * level,
        filter: closed, loop: d.loop?.beats ?? null, steady: d.playing && d.mode === 'normal', sync: d.sync, stemsOut: STEMS.filter((s) => d.hasStems && !d.stems[s]).join(' '),
        trackId: d.track?.id ?? null, tail: d.echoOut || d.mode === 'spin' || d.mode === 'brake' || d.tailUntil > time || (d.effect.on && (d.effect.name === 'echo' || d.effect.name === 'reverb') && d.playing),
        echo: d.echoOut || (d.effect.on && d.effect.name === 'echo'),
      };
    }) as [DeckLook, DeckLook];
    return { time, decks, offsetMs: decks[0].playing && decks[1].playing ? engine.beatOffsetMs(1, time) : null };
  }

  tick(): void {
    const { engine } = this;
    if (engine.clips > this.clips) { this.clips = engine.clips; this.emit('clip', { time: engine.now() }); }
    // In the sandbox the room only hears the song that was playing, so nothing the player tries counts.
    if (engine.sandbox) { this.last = null; return; }
    const now = this.look();
    const before = this.last;
    this.last = now;
    const dt = before ? clamp(now.time - before.time, 0, 0.25) : 0;
    this.watchLoops(now);
    const heard = DECKS.filter((d) => now.decks[d].audible);
    if (heard.length > 0) this.heardLast = now.time;

    if (this.current === null) {
      if (heard.length === 0) { this.watchSilence(now); return; }
      this.endSilence(now);
      const first = heard.length === 2 && now.decks[1].level > now.decks[0].level ? 1 : heard[0]!;
      this.current = first;
      this.currentTrack = now.decks[first].trackId;
      this.aloneSince = now.time;
    }
    const room = this.current;
    this.watchTempo(now, room);

    if (this.running) this.follow(now, dt);
    else {
      const next = other(room);
      const swapped = now.decks[room].trackId !== this.currentTrack && now.decks[room].audible;
      if (now.decks[next].audible) {
        this.running = this.begin(now, room, next);
        this.endSilence(now);
        this.follow(now, dt);
      } else if (swapped) {
        // The same deck came back with another song.
        this.running = { ...this.begin(now, room, room), fromTrack: this.currentTrack };
        this.endSilence(now);
        this.finish(now);
      } else if (!now.decks[room].audible) this.watchSilence(now);
      else this.endSilence(now);
    }
  }

  // ---- silence

  private watchSilence(now: Snapshot): void {
    const ringing = now.decks.some((d) => d.tail) && now.time - this.heardLast < JUDGE.effectTailSeconds;
    if (ringing) return;
    this.silentSince ??= Math.max(this.heardLast, now.time - 0.05);
  }

  /** Seconds since the room went quiet, 0 while there is sound. */
  silence(): number { return this.silentSince === null || !this.last ? 0 : this.last.time - this.silentSince; }

  private endSilence(now: Snapshot): number {
    if (this.silentSince === null) return 0;
    const seconds = now.time - this.silentSince;
    const from = this.silentSince;
    this.silentSince = null;
    if (seconds > JUDGE.gapSeconds && this.current !== null) { this.emit('gap', { from, seconds }); if (this.running) this.running.silence += seconds; return seconds; }
    return 0;
  }

  // ---- a transition

  private begin(now: Snapshot, from: DeckId, to: DeckId): Running {
    const [old, fresh] = [now.decks[from], now.decks[to]];
    const [gOld, gFresh] = [this.engine.grid(from), this.engine.grid(to)];
    let phrase: Running['phrase'] = null;
    if (gOld && gFresh && old.beat !== null && fresh.beat !== null && old.playing && fresh.playing && from !== to) {
      const length = phraseBeats(gFresh);
      let error: number;
      if (gOld.beatsPerBar === gFresh.beatsPerBar) {
        // Far apart in tempo, Sync runs one song in double or half time. Its beats then pass twice or half as fast.
        const ratio = fresh.bpm !== null && old.bpm !== null ? fresh.bpm / old.bpm : 1;
        const twice = [2, 0.5].find((x) => Math.abs(ratio / x - 1) < 0.1) ?? 1;
        error = wrap(fresh.beat / twice - old.beat, length);
        // A loop repeats its beats, so the song in it may stand anywhere in the phrase.
        if (old.loop !== null && old.loop >= 1) error = Math.abs(wrap(error, old.loop)) < Math.abs(error) ? wrap(error, old.loop) : error;
      } else {
        // Different bars never line up for long. What counts is that a phrase starts where a phrase ends.
        error = clamp(wrap(fresh.beat, length), -length / 2, length / 2) - wrap(old.beat, phraseBeats(gOld)) * (length / phraseBeats(gOld));
        error = wrap(error, length);
      }
      phrase = { error, length, bar: gFresh.beatsPerBar };
    }
    const both = old.playing && fresh.playing && old.bpm !== null && fresh.bpm !== null && from !== to;
    return {
      from, to, fromTrack: this.currentTrack, start: now.time, silence: 0, phrase, swapBeats: null,
      // matchRate allows half and double time, so 70 against 140 is no difference.
      tempoGap: both ? 1 / matchRate(fresh.bpm!, old.bpm!) - 1 : null,
      offsets: 0, signed: 0, offsetCount: 0, loudness: 0, loudnessCount: 0, bassBeats: 0, overlapBeats: 0, sync: fresh.sync || old.sync, history: [],
    };
  }

  private follow(now: Snapshot, dt: number): void {
    const t = this.running!;
    const [old, fresh] = [now.decks[t.from], now.decks[t.to]];
    const together = old.audible && fresh.audible;
    const beats = ((old.bpm ?? 120) * dt) / 60;
    if (together || t.offsetCount === 0) {
      const offset = this.engine.beatOffsetMs(t.to, now.time);
      if (offset !== null && old.steady && fresh.steady && (together || now.time - t.start < 0.02)) { t.offsets += Math.abs(offset); t.signed += offset; t.offsetCount++; }
    }
    if (together || t.loudnessCount === 0) { t.loudness += fresh.loudness - old.loudness; t.loudnessCount++; }
    if (together) {
      t.overlapBeats += beats;
      if (old.bass >= JUDGE.bass.openGain && fresh.bass >= JUDGE.bass.openGain) t.bassBeats += beats;
      t.sync ||= old.sync || fresh.sync;
      const grid = this.engine.grid(t.from);
      t.history.push({ time: now.time, beat: old.beat ?? 0, barPhase: grid && old.beat !== null ? wrap(old.beat, grid.beatsPerBar) : 0, looks: now.decks });
    }
    if (together) { this.aloneSince = now.time; this.endSilence(now); return; }
    if (!old.audible && !fresh.audible) {
      // Both stopped in the middle of the mix. The room hears nothing.
      this.aloneSince = now.time;
      this.watchSilence(now);
      return;
    }
    this.endSilence(now);
    if (now.time - this.aloneSince < JUDGE.transitionEndSeconds) return;
    if (fresh.audible) { this.finish(now); return; }
    // The new song left again, so there was no transition. A long try that came to nothing still broke the flow.
    if (t.overlapBeats >= JUDGE.flow.abandonedBeats) this.abandoned++;
    this.running = null;
    this.current = t.from;
  }

  private finish(now: Snapshot): void {
    const t = this.running!;
    const same = t.from === t.to;
    const technique = same ? 'cut' : this.techniqueOf(t, now);
    const [gOld, gFresh] = [this.engine.grid(t.from), this.engine.grid(t.to)];
    const jump = t.tempoGap !== null && Math.abs(t.tempoGap) > JUDGE.jump.tempoGap && t.overlapBeats < JUDGE.jump.overlapBeats;
    // An echo or a spin covers the end of the old song, so nobody hears its tempo against the new one.
    const covered = (technique === 'echo out' || technique === 'backspin') && t.overlapBeats < JUDGE.jump.overlapBeats;
    const counted = t.offsetCount > 0 && !jump && !same;
    // Songs with different bars, and songs that spin or brake away, have no common beat to hold.
    const meets = gOld !== null && gFresh !== null && gOld.beatsPerBar === gFresh.beatsPerBar;
    const measures: Measures = {
      offsetMs: counted && meets ? t.offsets / t.offsetCount : null, signedMs: counted && meets ? t.signed / t.offsetCount : null,
      tempoGap: jump || covered || !meets || same ? null : t.tempoGap,
      phraseBeats: t.phrase?.error ?? null, phraseLength: t.phrase?.length ?? 32,
      bassBeats: same ? null : t.bassBeats, loudnessDb: t.loudnessCount > 0 && !same ? t.loudness / t.loudnessCount : null,
      silence: t.silence, abandoned: this.abandoned, overlapBeats: t.overlapBeats, swapBeats: t.swapBeats, bars: gOld && gFresh ? [gOld.beatsPerBar, gFresh.beatsPerBar] : null,
    };
    const all = scoresOf(measures, t.phrase?.bar ?? 4);
    const scores = Object.fromEntries(SKILLS.map((s) => [s, this.skills.has(s) ? all[s] : null])) as Record<Skill, number | null>;
    const known = SKILLS.flatMap((s) => scores[s] ?? []);
    const result: Transition = {
      from: t.from, to: t.to, fromTrack: t.fromTrack, toTrack: now.decks[t.to].trackId, start: t.start, end: now.time, technique, measures, scores,
      score: known.length === 0 ? 100 : known.reduce((a, b) => a + b, 0) / known.length, sync: t.sync,
    };
    this.running = null;
    this.abandoned = 0;
    this.current = t.to;
    this.currentTrack = now.decks[t.to].trackId;
    this.aloneSince = now.time;
    this.tempoTrail = [];
    this.emit('transition', result);
  }

  // ---- techniques

  private watchLoops(now: Snapshot): void {
    for (const d of DECKS) {
      const beats = now.decks[d].loop;
      const known = this.loops[d];
      if (beats === null) { if (now.decks[d].audible || !known) this.loops[d] = null; } else if (!known || known.beats !== beats) this.loops[d] = { since: now.time, beats };
    }
  }

  /** The tempo the room has been dancing to, while one deck carries it alone or both move together. */
  private watchTempo(now: Snapshot, room: DeckId): void {
    const { bpm, beat, audible, steady } = now.decks[room];
    if (!audible || !steady || bpm === null || beat === null) return;
    const last = this.tempoTrail[this.tempoTrail.length - 1];
    if (last && now.time - last.time < 0.1) return;
    this.tempoTrail.push({ time: now.time, bpm, beat });
    if (this.tempoTrail.length > 1200) this.tempoTrail.shift();
  }

  /** A change of the room's tempo so slow that nobody on the floor notices. */
  tempoRide(): { change: number; beats: number } | null {
    const T = TECHNIQUE.tempoRide;
    const trail = this.tempoTrail;
    let best: { change: number; beats: number } | null = null;
    let start = 0;
    let recent = 0;
    for (let i = 1; i < trail.length; i++) {
      const b = trail[i]!;
      // Small steps are fine as long as four beats never move the floor by more than it can miss.
      while (recent < i - 1 && ((b.time - trail[recent]!.time) * b.bpm) / 60 > 4) recent++;
      if (Math.abs(b.bpm / trail[Math.max(start, recent)]!.bpm - 1) > T.maxStepPerBeat * 4 || b.time - trail[i - 1]!.time > 4) { start = i; continue; }
      const from = trail[start]!;
      const change = Math.abs(b.bpm / from.bpm - 1);
      const beats = ((b.time - from.time) * (from.bpm + b.bpm)) / 120;
      if (change >= T.minChange && beats >= T.minBeats && (!best || change > best.change)) best = { change, beats };
    }
    return best;
  }

  private techniqueOf(t: Running, now: Snapshot): Technique {
    const T = TECHNIQUE;
    const leftAt = t.history[t.history.length - 1]?.time ?? t.start;
    const recent = (name: string, seconds: number): boolean => this.acts.some((a) => a.deck === t.from && a.name === name && a.time >= leftAt - seconds && a.time <= now.time);
    if (recent('backspin', T.backspin.withinSeconds)) return 'backspin';
    if (t.overlapBeats <= T.echoOut.maxOverlapBeats && (recent('echo out', JUDGE.effectTailSeconds) || now.decks[t.from].echo)) return 'echo out';
    const h = t.history;
    if (t.overlapBeats >= T.stemSwap.minOverlapBeats && this.stemSwap(h, t)) return 'stem swap';
    const loop = this.loops[t.from];
    if (loop && loop.beats <= T.loopOut.maxLoopBeats && ((leftAt - loop.since) * (now.decks[t.from].bpm ?? 120)) / 60 >= loop.beats * T.loopOut.minRepeats) return 'loop out';
    if (t.overlapBeats >= T.bassSwap.minOverlapBeats && this.bassSwap(h, t)) return 'bass swap';
    if (this.filterFade(h, t)) return 'filter fade';
    if (t.overlapBeats <= T.cut.maxOverlapBeats) return 'cut';
    return this.tempoRide() ? 'tempo ride' : 'blend';
  }

  /** The bass of one song hands over to the bass of the other within two beats, on a bar line. */
  private bassSwap(h: Running['history'], t: Running): boolean {
    const open = JUDGE.bass.openGain;
    const { tradeBeats, barLineBeats } = TECHNIQUE.bassSwap;
    const knobOpen = (i: number, d: DeckId): boolean => h[i]!.looks[d].bass / Math.max(0.05, h[i]!.looks[d].level) >= open;
    // The new song has to come in without its bass, and the old one has to have it.
    const early = h.findIndex((x) => x.beat - h[0]!.beat > 1);
    if (early < 1 || knobOpen(early, t.to) || !knobOpen(early, t.from)) return false;
    let opened = -1, closed = -1;
    for (let i = 1; i < h.length; i++) {
      if (opened < 0 && knobOpen(i, t.to)) opened = i;
      if (closed < 0 && !knobOpen(i, t.from)) closed = i;
    }
    if (opened < 0 || closed < 0) return false;
    // The swap is done when both have moved. A tick of the judge is 25 ms, hence the small allowance.
    const phase = Math.abs(h[Math.max(opened, closed)]!.barPhase);
    if (Math.abs(h[opened]!.beat - h[closed]!.beat) > tradeBeats || phase > barLineBeats + 0.1) return false;
    t.swapBeats = phase;
    return true;
  }

  /** The filter of the old song closes slowly and is shut when it leaves. */
  private filterFade(h: Running['history'], t: Running): boolean {
    const { minBeats, closedAmount } = TECHNIQUE.filterFade;
    const last = h[h.length - 1];
    if (!last) return false;
    const end = last.looks[t.from].filter;
    if (Math.abs(end) < closedAmount) return false;
    const moving = h.filter((x) => Math.sign(x.looks[t.from].filter) === Math.sign(end) && Math.abs(x.looks[t.from].filter) > 0.05);
    const shut = h.find((x) => Math.abs(x.looks[t.from].filter) >= closedAmount && Math.sign(x.looks[t.from].filter) === Math.sign(end))!;
    return shut.beat - moving[0]!.beat >= minBeats * 0.5 && last.beat - moving[0]!.beat >= minBeats;
  }

  /** Parts of the songs trade places while both play: one song's beat under the other's voice. */
  private stemSwap(h: Running['history'], t: Running): boolean {
    const out = h.filter((x) => x.looks[t.from].stemsOut !== '' || x.looks[t.to].stemsOut !== '');
    if (out.length < 2) return false;
    const muted = out[out.length - 1]!.beat - out[0]!.beat;
    const changed = new Set(h.map((x) => `${x.looks[t.from].stemsOut}|${x.looks[t.to].stemsOut}`)).size > 1;
    return muted >= TECHNIQUE.stemSwap.minOverlapBeats && changed;
  }
}

/** Exponential average, so that a good evening counts and an old one fades. */
export const blendSkill = (old: number | null, score: number): number => (old === null ? score : old + JUDGE.skillWeight * (score - old));

/** What a mix says about the player's hands. What Sync did is not theirs, and a drill only moves the bars that it trains. */
export function scoresToLearn(t: Transition, trained: Skill[] | null): Record<Skill, number | null> {
  return Object.fromEntries(SKILLS.map((s) => [s, (t.sync && (s === 'beatmatch' || s === 'tempo')) || (trained && !trained.includes(s)) ? null : t.scores[s]])) as Record<Skill, number | null>;
}

export function updateSkills(skills: Record<Skill, number | null>, scores: Record<Skill, number | null>): Record<Skill, number | null> {
  return Object.fromEntries(SKILLS.map((s) => [s, scores[s] === null ? skills[s] : blendSkill(skills[s], scores[s])])) as Record<Skill, number | null>;
}
