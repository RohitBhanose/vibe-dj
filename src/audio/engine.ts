import { crossfaderGain, eqGain, faderGain, filterSetting, gainToDb, MASTER_DEFAULT, trimGain } from '@/shared/curves';
import { beatAt, bpmAt, clamp, matchRate, mod, partAt, timeAt, wrap } from '@/shared/music';
import { AUDIO, JUDGE, SYNC } from '@/shared/tuning';
import {
  DECKS, DRUMS, other, STEMS,
  type AudioPart, type CrossfaderCurve, type DeckId, type DrumName, type EffectName, type Grid, type HotCue, type OutputMode, type PartName,
  type SavedLoop, type StemName, type Track, type TrackAudio,
} from '@/shared/types';
import type { Backend, MeterReading, Player, StripSettings } from './backend';
import type { DeckAction, DeckMode, DeckReport } from './deck-core';

export type Knob = 'gain' | 'high' | 'mid' | 'low' | 'filter';
export const KNOBS: readonly Knob[] = ['gain', 'high', 'mid', 'low', 'filter'];
export const PITCH_RANGES = [8, 16, 50] as const;

export interface Effect { name: EffectName; on: boolean; amount: number; length: number }

export interface Deck {
  readonly id: DeckId;
  track: Track | null;
  hasStems: boolean;
  playing: boolean;
  mode: DeckMode;
  /** Tempo slider in percent, positive is faster. */
  pitch: number;
  pitchRange: number;
  bend: number;
  keyLock: boolean;
  sync: boolean;
  slip: boolean;
  vinyl: boolean;
  cue: number;
  cueHeld: boolean;
  hotCues: (HotCue | null)[];
  hotCueHeld: number | null;
  savedLoops: (SavedLoop | null)[];
  loop: { start: number; end: number; beats: number } | null;
  loopBeats: number;
  loopIn: number | null;
  roll: number | null;
  knobs: Record<Knob, number>;
  volume: number;
  pfl: boolean;
  effect: Effect;
  /** When the echo or reverb tail of this deck will have died away. */
  tailUntil: number;
  echoOut: boolean;
  stems: Record<StemName, boolean>;
  /** The two halves of the drums. The drum stem is on while one of them is. */
  drums: Record<DrumName, boolean>;
}

export interface EngineEvents {
  /** A button, a track or anything else that menus and labels depend on. */
  change: { deck: DeckId | null };
  load: { deck: DeckId; track: Track };
  eject: { deck: DeckId };
  ended: { deck: DeckId };
  /** Something the judge needs to know that the snapshot does not show. */
  act: { deck: DeckId; name: 'backspin' | 'brake' | 'echo out' | 'jump' | 'loop' | 'loop off' | 'stem' | 'play' | 'stop'; time: number; cue?: number };
  /** A hand moving the record. */
  scratch: { deck: DeckId; velocity: number; time: number };
  sample: { slot: number; time: number };
  /** Sync let go of a deck, because the beat of a song changed to something it cannot follow. */
  letgo: { deck: DeckId };
  meter: MeterReading;
}

type Listener<K extends keyof EngineEvents> = (event: EngineEvents[K]) => void;

interface Model { position: number; rate: number; time: number; playing: boolean; mode: DeckMode; loop: { start: number; end: number } | null; slip: number | null }

const emptyModel = (): Model => ({ position: 0, rate: 0, time: 0, playing: false, mode: 'normal', loop: null, slip: null });

function newDeck(id: DeckId): Deck {
  return {
    id, track: null, hasStems: false, playing: false, mode: 'normal', pitch: 0, pitchRange: 8, bend: 0, keyLock: true, sync: false,
    slip: false, vinyl: false, cue: 0, cueHeld: false, hotCues: Array.from({ length: 8 }, () => null), hotCueHeld: null,
    savedLoops: Array.from({ length: 8 }, () => null), loop: null, loopBeats: 4, loopIn: null, roll: null,
    knobs: { gain: 0.5, high: 0.5, mid: 0.5, low: 0.5, filter: 0.5 }, volume: 1, pfl: false,
    effect: { name: 'echo', on: false, amount: 0.6, length: 0.75 }, tailUntil: 0, echoOut: false,
    stems: { vocal: true, drums: true, bass: true, melody: true }, drums: { kick: true, hihat: true },
  };
}

/**
 * The desk without a screen: every control behaves as section 4.3 of the specification says.
 * Mouse, keyboard, commands, MIDI, demo hands and test bots all end up here.
 */
export class Engine {
  readonly decks: [Deck, Deck] = [newDeck(0), newDeck(1)];
  crossfader = 0.5;
  curve: CrossfaderCurve = 'smooth';
  master = 0.5;
  previewLevel = 0.8;
  output: OutputMode = 'split';
  quantize = true;
  crossfaderCut = false;
  /** The deck that goes silent while the crossfader is cut: the one under the player's hand. */
  private cutDeck: DeckId = 0;
  sandbox: { house: DeckId } | null = null;
  clips = 0;

  private readonly models: Model[] = [emptyModel(), emptyModel(), emptyModel()];
  private readonly sent = [0, 0, 0];
  /** Audio time at which a deck that was told to play really starts. Reports from before that say nothing. */
  private readonly startsAt = [0, 0, 0];
  private seq = 0;
  private readonly syncOffset: [number, number] = [0, 0];
  /** The parts of the two songs that were playing when Sync last looked. */
  private readonly syncParts = ['', ''];
  /** Seconds from this desk to the ear. Whoever plays by ear answers to what left the desk that long ago. */
  lag: () => number = () => 0;
  /** Audio time at which a deck last started, jumped or was loaded, and at which its loop closed. */
  private readonly movedAt = [0, 0, 0];
  private readonly loopedAt = [0, 0, 0];
  private glide: { to: number; speed: number } | null = null;
  private lastTick = 0;
  private readonly audio: (TrackAudio | null)[] = [null, null];
  private saved: { crossfader: number; decks: { deck: Deck; position: number }[] } | null = null;
  private house: StripSettings | null = null;
  private readonly listeners: { [K in keyof EngineEvents]: Set<Listener<K>> } = {
    change: new Set(), load: new Set(), eject: new Set(), ended: new Set(), act: new Set(), scratch: new Set(), sample: new Set(), letgo: new Set(), meter: new Set(),
  };

  constructor(readonly backend: Backend) {
    backend.onReport((player, report) => this.onReport(player, report));
    backend.onMeter((reading) => {
      if (reading.clip) this.clips++;
      this.emit('meter', reading);
    });
    this.applyMaster();
    for (const deck of DECKS) this.applyStrip(deck);
  }

  // ---- events and clock

  on<K extends keyof EngineEvents>(name: K, listener: Listener<K>): () => void {
    const set = this.listeners[name] as Set<Listener<K>>;
    set.add(listener);
    return () => { set.delete(listener); };
  }

  private emit<K extends keyof EngineEvents>(name: K, event: EngineEvents[K]): void {
    for (const listener of this.listeners[name] as Set<Listener<K>>) listener(event);
  }

  private changed(deck: DeckId | null): void { this.emit('change', { deck }); }
  private act(deck: DeckId, name: EngineEvents['act']['name'], cue?: number): void { this.emit('act', { deck, name, time: this.now(), cue }); }

  now(): number { return this.backend.now(); }

  /** Ideal position of a deck in seconds of the track, at audio time `time`. */
  position(deck: Player, time = this.now()): number {
    const m = this.models[deck]!;
    const sr = this.backend.sampleRate;
    let p = m.position + (m.playing || m.mode === 'scratch' ? m.rate * Math.max(-0.5, time - m.time) * sr : 0);
    if (m.loop && m.mode === 'normal' && p >= m.loop.end && m.position < m.loop.end) {
      p = m.loop.start + mod(p - m.loop.start, m.loop.end - m.loop.start);
    }
    return p / sr;
  }

  /**
   * The place in the song that can be heard right now. The screen shows this one, so that what the eye sees lands
   * together with what the ear hears, also on Bluetooth. A hand on the record sees its own moves at once.
   */
  heard(deck: DeckId, time = this.now()): number {
    const m = this.models[deck]!;
    const lag = clamp(this.lag(), 0, 0.5);
    if (lag === 0 || !m.playing || m.mode !== 'normal') return this.position(deck, time);
    const at = Math.max(time - lag, this.movedAt[deck]!);
    const p = this.position(deck, at);
    const { loop } = this.decks[deck];
    return loop && p < loop.start && at > this.loopedAt[deck]! ? p + loop.end - loop.start : p;
  }

  /** The beat that can be heard right now. */
  heardBeat(deck: DeckId): number | null {
    const grid = this.grid(deck);
    return grid ? beatAt(grid, this.heard(deck)) : null;
  }

  /** Real speed right now, including nudges and scratches. */
  speed(deck: DeckId): number {
    const m = this.models[deck]!;
    return m.playing || m.mode === 'scratch' ? m.rate : 0;
  }

  slipPosition(deck: DeckId): number | null {
    const m = this.models[deck]!;
    return m.slip === null ? null : m.slip / this.backend.sampleRate;
  }

  /** Speed set by the tempo slider or Sync. */
  rate(deck: DeckId): number { return 1 + this.decks[deck].pitch / 100; }

  grid(deck: DeckId): Grid | null { return this.decks[deck].track?.analysis?.grid ?? null; }

  /** Tempo the player hears from a deck, without nudges. */
  bpm(deck: DeckId, time = this.now()): number | null {
    const grid = this.grid(deck);
    return grid ? bpmAt(grid, this.position(deck, time)) * this.rate(deck) : null;
  }

  beat(deck: DeckId, time = this.now()): number | null {
    const grid = this.grid(deck);
    return grid ? beatAt(grid, this.position(deck, time)) : null;
  }

  /** How far this deck's beat is ahead of the other's, in ms. Null when there is nothing to compare. */
  beatOffsetMs(deck: DeckId, time = this.now()): number | null {
    const phase = this.phaseError(deck, time);
    const bpm = this.bpm(other(deck), time);
    return phase === null || bpm === null ? null : (phase * 60000) / bpm;
  }

  /** Beat phase of this deck minus the other's, in beats of the other deck, allowing half and double time. */
  private phaseError(deck: DeckId, time: number): number | null {
    const mine = this.beat(deck, time);
    const theirs = this.beat(other(deck), time);
    const myBpm = this.bpm(deck, time);
    const theirBpm = this.bpm(other(deck), time);
    if (mine === null || theirs === null || myBpm === null || theirBpm === null) return null;
    const ratio = Math.log2(theirBpm / myBpm);
    if (ratio > 0.5) return wrap(mine * 2 - theirs, 1);
    if (ratio < -0.5) return wrap(mine - theirs * 2, 1) / 2;
    return wrap(mine - theirs, 1);
  }

  private send(player: Player, action: DeckAction, at?: number): void {
    const seq = ++this.seq;
    this.sent[player] = seq;
    this.backend.send(player, at === undefined ? { ...action, seq } : { ...action, seq, at });
  }

  private onReport(player: Player, report: DeckReport): void {
    if (report.seq < this.sent[player]! || report.time < this.startsAt[player]!) return;
    const m = this.models[player]!;
    m.position = report.position;
    m.rate = report.rate;
    m.time = report.time;
    m.playing = report.playing;
    m.mode = report.mode;
    m.loop = report.loop;
    m.slip = report.slip;
    if (player === 2) return;
    const deck = this.decks[player];
    deck.mode = report.mode;
    if (deck.playing && !report.playing) {
      deck.playing = false;
      deck.loop = null;
      const atEnd = deck.track !== null && report.position >= deck.track.duration * this.backend.sampleRate - 64;
      if (atEnd) this.emit('ended', { deck: player });
      this.act(player, 'stop');
      this.changed(player);
    }
  }

  /** What the deck will be doing until the worklet confirms it. */
  private predict(deck: DeckId, change: Partial<Model>): void { Object.assign(this.models[deck]!, change); }

  /** Called about 40 times a second. Keeps Sync, glides and effect lengths up to date. */
  tick(): void {
    const now = this.now();
    const dt = clamp(now - this.lastTick, 0, 0.2);
    this.lastTick = now;
    if (this.glide) {
      const step = this.glide.speed * dt;
      const left = this.glide.to - this.crossfader;
      if (Math.abs(left) <= step) { this.crossfader = this.glide.to; this.glide = null; } else this.crossfader += Math.sign(left) * step;
      this.applyMix();
    }
    for (const id of DECKS) {
      const deck = this.decks[id];
      if (deck.sync && deck.track) this.followSync(id, now);
      if (deck.track && (deck.effect.on || deck.tailUntil > now)) this.applyStrip(id);
      if (deck.echoOut && deck.tailUntil <= now) this.endEchoOut(id);
    }
  }

  // ---- loading

  /** Gets the sound ready for `load` and `upgrade`, which then take no time. */
  async ready(audio: TrackAudio): Promise<AudioPart[] | undefined> { return this.backend.ahead?.(audio.parts); }

  /** `ready` comes from the function of that name. */
  load(id: DeckId, track: Track, audio: TrackAudio, ready?: AudioPart[]): void {
    const deck = this.decks[id];
    const keep = { pitchRange: deck.pitchRange, keyLock: deck.keyLock, slip: deck.slip, vinyl: deck.vinyl, sync: deck.sync, knobs: deck.knobs, volume: deck.volume, pfl: deck.pfl, effect: { ...deck.effect, on: false }, loopBeats: deck.loopBeats };
    if (deck.playing) this.act(id, 'stop');
    // The song the room is hearing keeps its speed. From here on the new one has to follow.
    if (this.decks[other(id)].playing) this.decks[other(id)].sync = false;
    Object.assign(deck, newDeck(id), keep);
    deck.track = track;
    deck.hasStems = audio.parts.length > 1;
    deck.hotCues = track.hotCues.map((c) => (c ? { ...c } : null));
    deck.savedLoops = track.savedLoops.map((l) => (l ? { ...l } : null));
    deck.cue = track.cue ?? this.firstBeat(track);
    this.audio[id] = audio;
    this.startsAt[id] = 0;
    this.send(id, { type: 'load', parts: ready ?? audio.parts, length: audio.length, owned: ready !== undefined });
    this.send(id, { type: 'keyLock', on: deck.keyLock });
    this.send(id, { type: 'slip', on: deck.slip });
    this.send(id, { type: 'grid', grid: track.analysis?.grid ?? null });
    this.send(id, { type: 'rate', value: 1 });
    this.predict(id, emptyModel());
    this.place(id, deck.cue);
    this.applyStrip(id);
    if (deck.sync) this.matchTempo(id);
    this.emit('load', { deck: id, track });
    this.changed(id);
  }

  /** The cue point back to the first bar. */
  freshCue(id: DeckId): void { const deck = this.decks[id]; if (deck.track) { deck.cue = this.firstBeat(deck.track); this.changed(id); } }

  private firstBeat(track: Track): number {
    const grid = track.analysis?.grid;
    if (!grid) return 0;
    let t = timeAt(grid, 0);
    const bar = (grid.beatsPerBar * 60) / grid.bpm;
    while (t < 0) t += bar;
    while (t - bar >= 0) t -= bar;
    return t;
  }

  /** True when better audio, usually finished stems, was swapped in without a jump. */
  upgrade(id: DeckId, audio: TrackAudio, ready?: AudioPart[]): boolean {
    const deck = this.decks[id];
    if (!deck.track) return false;
    this.audio[id] = audio;
    deck.hasStems = audio.parts.length > 1;
    this.send(id, { type: 'swap', parts: ready ?? audio.parts, length: audio.length, owned: ready !== undefined });
    this.sendParts(id, id);
    this.changed(id);
    return true;
  }

  eject(id: DeckId): void {
    const deck = this.decks[id];
    if (!deck.track) return;
    const wasPlaying = deck.playing;
    this.audio[id] = null;
    this.startsAt[id] = 0;
    this.send(id, { type: 'unload' });
    this.predict(id, emptyModel());
    const { cue, hotCues, savedLoops, loopIn } = newDeck(id);
    Object.assign(deck, { track: null, playing: false, loop: null, roll: null, hasStems: false, cueHeld: false, hotCueHeld: null, cue, hotCues, savedLoops, loopIn });
    if (wasPlaying) this.act(id, 'stop');
    this.emit('eject', { deck: id });
    this.changed(id);
  }

  /** Every knob, fader and switch of a deck back to where a fresh desk has it. */
  resetDeck(id: DeckId): void {
    const { track, hasStems, playing, mode, cue, hotCues, savedLoops } = this.decks[id];
    Object.assign(this.decks[id], newDeck(id), { track, hasStems, playing, mode, cue, hotCues, savedLoops });
    this.syncOffset[id] = 0;
    this.send(id, { type: 'keyLock', on: true });
    this.send(id, { type: 'slip', on: false });
    this.send(id, { type: 'gate', on: false, amount: 0.6, beats: 0.75 });
    this.sendParts(id, id);
    this.applyStrip(id);
    this.changed(id);
  }

  /** The grid was edited while the track is on the deck. */
  setGrid(id: DeckId, grid: Grid): void {
    const track = this.decks[id].track;
    if (!track?.analysis) return;
    track.analysis = { ...track.analysis, grid };
    this.send(id, { type: 'grid', grid });
    this.changed(id);
  }

  // ---- transport

  private samples(seconds: number): number { return seconds * this.backend.sampleRate; }

  /** Move the needle of a stopped deck. */
  private place(id: DeckId, time: number): void {
    this.send(id, { type: 'seek', position: this.samples(time) });
    this.predict(id, { position: this.samples(time), time: this.now(), playing: false, rate: 0 });
  }

  /** Move a playing deck so that it is at `time` at the audio time `at`. */
  private jumpAt(id: DeckId, time: number, at: number): void {
    this.send(id, { type: 'seek', position: this.samples(time) }, at);
    this.predict(id, { position: this.samples(time), time: at });
    this.movedAt[id] = at;
  }

  private startAt(id: DeckId, time: number, at: number): void {
    const deck = this.decks[id];
    this.startsAt[id] = at;
    this.movedAt[id] = at;
    this.send(id, { type: 'play', position: this.samples(time) }, at);
    this.predict(id, { position: this.samples(time), time: at, playing: true, mode: 'normal', rate: this.rate(id) * (1 + deck.bend) });
    deck.playing = true;
    deck.mode = 'normal';
    this.act(id, 'play');
    this.changed(id);
  }

  /** `lag` is for a press made by ear: the song joins in as if the press had come when the sound left the desk. */
  play(id: DeckId, lag = 0): void {
    const deck = this.decks[id];
    if (!deck.track) return;
    deck.cueHeld = false;
    deck.hotCueHeld = null;
    if (deck.playing) return;
    if (deck.echoOut) this.endEchoOut(id);
    const at = this.now() + AUDIO.startLead;
    let time = this.position(id);
    if (time >= deck.track.duration - 0.01) time = deck.cue;
    const late = this.decks[other(id)].playing ? lag : 0;
    if (deck.sync) {
      this.matchTempo(id);
      time = this.inPhase(id, time, at - late);
      this.syncOffset[id] = 0;
    }
    time += late * this.rate(id);
    this.startAt(id, time, at);
  }

  pause(id: DeckId): void {
    const deck = this.decks[id];
    if (!deck.playing) return;
    this.halt(id, this.position(id));
  }

  private halt(id: DeckId, time: number): void {
    const deck = this.decks[id];
    const was = deck.playing;
    // Set first: the report that answers must not look like a deck that stopped by itself.
    deck.playing = false;
    this.startsAt[id] = 0;
    this.send(id, { type: 'loopOff', back: false });
    this.send(id, { type: 'pause', position: this.samples(time) });
    this.predict(id, { position: this.samples(time), time: this.now(), playing: false, rate: 0, mode: 'normal', loop: null, slip: null });
    Object.assign(deck, { playing: false, mode: 'normal', loop: null, roll: null, cueHeld: false, hotCueHeld: null });
    if (was) this.act(id, 'stop');
    this.changed(id);
  }

  playPause(id: DeckId): void {
    const deck = this.decks[id];
    if (deck.playing && !deck.cueHeld && deck.hotCueHeld === null) this.pause(id);
    else if (deck.playing) { deck.cueHeld = false; deck.hotCueHeld = null; this.changed(id); } else this.play(id, this.lag());
  }

  stop(id: DeckId): void {
    if (this.decks[id].track) this.halt(id, this.decks[id].cue);
  }

  cueDown(id: DeckId): void {
    const deck = this.decks[id];
    if (!deck.track) return;
    if (deck.playing) { this.halt(id, deck.cue); return; }
    const time = this.position(id);
    if (Math.abs(time - deck.cue) < 0.003) {
      this.startAt(id, deck.cue, this.now());
      deck.cueHeld = true;
    } else {
      this.setCue(id, time);
    }
    this.changed(id);
  }

  cueUp(id: DeckId): void {
    const deck = this.decks[id];
    if (deck.cueHeld && deck.playing) this.halt(id, deck.cue);
    deck.cueHeld = false;
  }

  /** Put the cue point at a time, on the beat when Quantize is on, and go there if stopped. */
  setCue(id: DeckId, time = this.position(id)): void {
    const deck = this.decks[id];
    if (!deck.track) return;
    deck.cue = this.snap(id, time);
    if (!deck.playing) this.place(id, deck.cue);
    this.changed(id);
  }

  private snap(id: DeckId, time: number, beats = 1): number {
    const grid = this.grid(id);
    if (!this.quantize || !grid) return Math.max(0, time);
    let snapped = timeAt(grid, Math.round(beatAt(grid, time) / beats) * beats);
    while (snapped < 0) snapped = timeAt(grid, beatAt(grid, snapped) + beats);
    return snapped;
  }

  seek(id: DeckId, time: number): void {
    const deck = this.decks[id];
    if (!deck.track) return;
    const goal = clamp(time, 0, deck.track.duration);
    if (deck.loop) this.loopOff(id);
    if (deck.playing) {
      const at = this.now() + AUDIO.startLead;
      this.jumpAt(id, this.quantize ? this.keepPhase(id, goal, at) : goal, at);
      this.act(id, 'jump');
    } else this.place(id, goal);
    this.changed(id);
  }

  /** The nearest time to `goal` where the beat falls as it does now, so a jump does not break the groove. */
  private keepPhase(id: DeckId, goal: number, at: number): number {
    const grid = this.grid(id);
    if (!grid) return goal;
    const now = beatAt(grid, this.position(id, at));
    const phase = now - Math.round(now);
    return timeAt(grid, Math.round(beatAt(grid, goal) - phase) + phase);
  }

  // ---- tempo and sync

  private setRate(id: DeckId, pitch: number): void {
    this.decks[id].pitch = pitch;
    this.pushRate(id, this.rate(id));
  }

  private pushRate(id: DeckId, value: number): void {
    const now = this.now();
    const m = this.models[id]!;
    const position = this.samples(this.position(id, now));
    this.send(id, { type: 'rate', value });
    if (m.playing && m.mode === 'normal') this.predict(id, { position, time: now, rate: value * (1 + this.decks[id].bend) });
  }

  setPitch(id: DeckId, percent: number): void {
    const deck = this.decks[id];
    deck.sync = false;
    this.setRate(id, clamp(percent, -deck.pitchRange, deck.pitchRange));
    this.changed(id);
  }

  setPitchRange(id: DeckId, range: number): void { this.decks[id].pitchRange = range; this.changed(id); }

  /** Shift both decks together, keeping their difference. */
  shiftBoth(percent: number): void {
    for (const id of DECKS) {
      const factor = 1 + percent / 100;
      this.setRate(id, clamp((this.rate(id) * factor - 1) * 100, -50, 100));
    }
    this.changed(null);
  }

  private matchTempo(id: DeckId): boolean {
    const mine = this.grid(id);
    const theirs = this.bpm(other(id));
    if (!mine || theirs === null) return false;
    const rate = matchRate(bpmAt(mine, this.position(id)), theirs);
    this.setRate(id, (rate - 1) * 100);
    return true;
  }

  /** Match the tempo only, leaving the beat where it is. */
  matchBpm(id: DeckId): void { this.matchTempo(id); this.changed(id); }

  /** The time nearest `time` that puts this deck's beat in phase with the other at audio time `at`. With `size` 4 also its bar. */
  private inPhase(id: DeckId, time: number, at: number, size = 1): number {
    const grid = this.grid(id);
    const o = other(id);
    if (!grid || !this.decks[o].playing) return time;
    const theirs = this.beat(o, at);
    const theirBpm = this.bpm(o, at);
    if (theirs === null || theirBpm === null) return time;
    const mine = beatAt(grid, time);
    const ratio = Math.log2(theirBpm / (bpmAt(grid, time) * this.rate(id)));
    const error = ratio > 0.5 ? wrap(mine * 2 - theirs, size) / 2 : ratio < -0.5 ? wrap(mine - theirs * 2, size) : wrap(mine - theirs, size);
    let beat = mine - error;
    if (timeAt(grid, beat) < 0) beat += size;
    return timeAt(grid, beat);
  }

  setSync(id: DeckId, on: boolean): void {
    const deck = this.decks[id];
    deck.sync = on;
    if (on) {
      this.decks[other(id)].sync = false;
      this.syncOffset[id] = 0;
      if (this.matchTempo(id) && deck.playing) {
        const at = this.now() + AUDIO.startLead;
        this.jumpAt(id, this.inPhase(id, this.position(id, at), at, this.bar), at);
      }
      this.syncParts[id] = this.parts(id);
    }
    this.changed(null);
  }

  /** Two songs that both play fall into step bar on bar, so that kick meets kick and snare meets snare. */
  private get bar(): number {
    const [a, b] = DECKS.map((d) => this.grid(d)?.beatsPerBar);
    return a !== undefined && a === b ? a : 1;
  }

  /** Which part of each song is playing, counted in cuts. */
  private parts(id: DeckId, now = this.now()): string {
    return [id, other(id)].map((d) => { const grid = this.grid(d as DeckId); return grid ? partAt(grid, this.position(d as DeckId, now)) : 0; }).join(' ');
  }

  /** Follow the other deck's tempo, and on tracks whose own tempo moves, keep pulling the beat back. */
  private followSync(id: DeckId, now: number): void {
    const o = other(id);
    const mine = this.grid(id);
    if (!mine || !this.decks[o].track || this.decks[id].bend !== 0 || this.decks[o].bend !== 0) return;
    const [a, b] = [this.decks[id], this.decks[o]];
    // A song that plays alone keeps its speed, whatever is being done on the silent deck.
    if (a.playing && !b.playing) return;
    const theirs = this.bpm(o, now);
    if (theirs === null) return;
    let rate = matchRate(bpmAt(mine, this.position(id, now)), theirs);
    const moving = mine.anchors.length > 1 || (this.grid(o)?.anchors.length ?? 0) > 1;
    const parts = moving ? this.parts(id, now) : '';
    const crossed = parts !== this.syncParts[id];
    this.syncParts[id] = parts;
    if (moving && a.playing && b.playing && a.mode === 'normal' && b.mode === 'normal') {
      // One of the songs was cut here, or its beat changed. Pulling would take many beats, so fall back into step at once.
      if (crossed && Math.abs(rate / this.rate(id) - 1) > SYNC.follow) { a.sync = false; this.changed(null); this.emit('letgo', { deck: id }); return; }
      const error = this.phaseError(id, now);
      const off = error === null ? 0 : wrap(error - this.syncOffset[id], 1);
      if (crossed && Math.abs(off) > SYNC.jump && !a.loop && !b.loop) {
        this.syncOffset[id] = 0;
        this.setRate(id, (rate - 1) * 100);
        const at = now + AUDIO.startLead;
        this.jumpAt(id, this.inPhase(id, this.position(id, at), at, this.bar), at);
        return;
      }
      // Between the last beat before a cut and the first one after it there is nothing to follow.
      if (!this.atCut(id, now) && !this.atCut(o, now)) rate *= 1 - clamp(off * 0.5, -SYNC.pull, SYNC.pull);
    }
    if (Math.abs(rate - this.rate(id)) > 1e-10) this.setRate(id, (rate - 1) * 100);
  }

  private atCut(id: DeckId, now: number): boolean {
    const time = this.position(id, now);
    const next = this.grid(id)!.anchors.find((a) => a.time > time);
    return next?.cut === true;
  }

  /** Lean on the record: -1 slower, 1 faster, 0 let go. */
  nudge(id: DeckId, amount: number): void {
    const deck = this.decks[id];
    const now = this.now();
    const position = this.samples(this.position(id, now));
    deck.bend = amount * AUDIO.nudgeBend;
    this.send(id, { type: 'bend', value: deck.bend });
    const m = this.models[id]!;
    if (m.playing && m.mode === 'normal') this.predict(id, { position, time: now, rate: this.rate(id) * (1 + deck.bend) });
    if (amount === 0 && deck.sync) this.syncOffset[id] = this.phaseError(id, now) ?? 0;
  }

  /** Push the record by a fixed time, for single steps of the mouse wheel. */
  slide(id: DeckId, seconds: number): void {
    if (this.decks[id].playing) {
      const at = this.now() + AUDIO.startLead;
      this.jumpAt(id, this.position(id, at) + seconds, at);
      if (this.decks[id].sync) this.syncOffset[id] = this.phaseError(id, at) ?? 0;
    } else this.place(id, clamp(this.position(id) + seconds, 0, this.decks[id].track?.duration ?? 0));
  }

  setKeyLock(id: DeckId, on: boolean): void { this.decks[id].keyLock = on; this.send(id, { type: 'keyLock', on }); this.changed(id); }
  setSlip(id: DeckId, on: boolean): void { this.decks[id].slip = on; this.send(id, { type: 'slip', on }); this.changed(id); }
  setVinyl(id: DeckId, on: boolean): void { this.decks[id].vinyl = on; this.changed(id); }
  setQuantize(on: boolean): void { this.quantize = on; this.changed(null); }

  // ---- scratch and release effects

  /** Hand on the record, moving it at `velocity` times normal speed. */
  scratch(id: DeckId, velocity: number): void {
    if (!this.decks[id].track) return;
    const now = this.now();
    const position = this.samples(this.position(id, now));
    this.send(id, { type: 'scratch', velocity });
    this.predict(id, { position, time: now, rate: velocity, mode: 'scratch' });
    this.decks[id].mode = 'scratch';
    this.emit('scratch', { deck: id, velocity, time: now });
  }

  scratchEnd(id: DeckId): void {
    if (this.decks[id].mode !== 'scratch') return;
    this.send(id, { type: 'scratchEnd' });
    this.emit('scratch', { deck: id, velocity: 0, time: this.now() });
    this.decks[id].mode = 'normal';
    this.predict(id, { position: this.samples(this.position(id)), time: this.now(), mode: 'normal', rate: this.decks[id].playing ? this.rate(id) : 0 });
  }

  backspin(id: DeckId): void {
    if (!this.decks[id].playing) return;
    // It lasts until the next bar begins when the player throws it on beat 3, also in a slow song.
    const seconds = clamp(120 / (this.bpm(id) ?? 120), AUDIO.backspinSeconds, AUDIO.backspinLongest);
    this.send(id, { type: 'spin', seconds });
    this.decks[id].loop = null;
    this.act(id, 'backspin');
    this.changed(id);
  }

  brake(id: DeckId): void {
    if (!this.decks[id].playing) return;
    this.send(id, { type: 'brake' });
    this.decks[id].loop = null;
    this.act(id, 'brake');
    this.changed(id);
  }

  echoOut(id: DeckId): void {
    const deck = this.decks[id];
    if (!deck.playing || deck.echoOut) return;
    deck.effect = { name: 'echo', on: true, amount: Math.max(0.7, deck.effect.amount), length: deck.effect.name === 'echo' ? deck.effect.length : 0.75 };
    deck.echoOut = true;
    deck.tailUntil = this.now() + JUDGE.effectTailSeconds;
    this.applyStrip(id);
    this.act(id, 'echo out');
    this.changed(id);
  }

  private endEchoOut(id: DeckId): void {
    const deck = this.decks[id];
    deck.echoOut = false;
    deck.effect = { ...deck.effect, on: false };
    if (deck.playing) this.halt(id, this.position(id));
    this.applyStrip(id);
    this.changed(id);
  }

  // ---- loops, cues, jumps

  loop(id: DeckId, beats = this.decks[id].loopBeats): void {
    const deck = this.decks[id];
    if (!deck.track) return;
    if (deck.loop && deck.roll === null && Math.abs(deck.loop.beats - beats) < 1e-9) { this.loopOff(id); return; }
    deck.loopBeats = clamp(beats, AUDIO.minLoopBeats, AUDIO.maxLoopBeats);
    this.setLoop(id, this.snap(id, this.position(id), Math.min(1, deck.loopBeats)), deck.loopBeats, false);
    this.act(id, 'loop');
  }

  private setLoop(id: DeckId, start: number, beats: number, slip: boolean): void {
    const grid = this.grid(id);
    const end = grid ? timeAt(grid, beatAt(grid, start) + beats) : start + beats * 0.5;
    this.setLoopTimes(id, start, end, beats, slip);
  }

  private setLoopTimes(id: DeckId, start: number, end: number, beats: number, slip: boolean): void {
    const deck = this.decks[id];
    const now = this.now();
    const position = this.samples(this.position(id, now));
    deck.loop = { start, end, beats };
    this.loopedAt[id] = this.now() + (end - start) / this.rate(id);
    this.send(id, { type: 'loop', start: this.samples(start), end: this.samples(end), slip });
    const loop = { start: this.samples(start), end: this.samples(end) };
    const inside = position >= loop.end ? loop.start + mod(position - loop.start, loop.end - loop.start) : position;
    this.predict(id, { position: inside, time: now, loop });
    this.changed(id);
  }

  loopOff(id: DeckId): void {
    const deck = this.decks[id];
    if (!deck.loop) return;
    const now = this.now();
    const position = this.samples(this.position(id, now));
    const slip = this.models[id]!.slip;
    const back = deck.roll !== null;
    this.send(id, { type: 'loopOff', back });
    this.predict(id, { position: (back || deck.slip) && slip !== null ? slip : position, time: now, loop: null, slip: null });
    deck.loop = null;
    deck.roll = null;
    this.act(id, 'loop off');
    this.changed(id);
  }

  loopIn(id: DeckId): void {
    this.decks[id].loopIn = this.snap(id, this.position(id), 0.25);
    this.changed(id);
  }

  loopOut(id: DeckId): void {
    const deck = this.decks[id];
    if (deck.loopIn === null) return;
    const end = this.snap(id, this.position(id), 0.25);
    if (end - deck.loopIn < 0.02) return;
    const grid = this.grid(id);
    this.setLoopTimes(id, deck.loopIn, end, grid ? beatAt(grid, end) - beatAt(grid, deck.loopIn) : (end - deck.loopIn) * 2, false);
    deck.loopIn = null;
    this.act(id, 'loop');
  }

  resizeLoop(id: DeckId, factor: 0.5 | 2): void {
    const deck = this.decks[id];
    const beats = clamp((deck.loop?.beats ?? deck.loopBeats) * factor, AUDIO.minLoopBeats, AUDIO.maxLoopBeats);
    deck.loopBeats = beats;
    if (deck.loop) this.setLoop(id, deck.loop.start, beats, deck.roll !== null);
    this.changed(id);
  }

  /** A loop that lasts as long as it is held, while the track moves on underneath. */
  rollDown(id: DeckId, beats: number, from?: number): void {
    const deck = this.decks[id];
    if (!deck.track || !deck.playing) return;
    deck.roll = beats;
    this.setLoop(id, from ?? this.snap(id, this.position(id), Math.min(1, beats)), beats, true);
  }

  rollUp(id: DeckId): void { if (this.decks[id].roll !== null) this.loopOff(id); }

  /** Slicer: the eight beats around the needle, one per pad, held like a roll. */
  sliceDown(id: DeckId, slice: number): void {
    const grid = this.grid(id);
    const deck = this.decks[id];
    if (!grid || !deck.playing) return;
    const block = Math.floor(beatAt(grid, this.slipPosition(id) ?? this.position(id)) / 8) * 8;
    const at = this.now() + AUDIO.startLead;
    const phase = mod(beatAt(grid, this.position(id, at)), 1);
    const start = timeAt(grid, block + slice);
    this.rollDown(id, 1, start);
    this.jumpAt(id, timeAt(grid, block + slice + phase), at);
  }

  hotCueDown(id: DeckId, index: number): void {
    const deck = this.decks[id];
    if (!deck.track) return;
    const cue = deck.hotCues[index];
    if (!cue) {
      deck.hotCues[index] = { time: this.snap(id, this.position(id)) };
      this.changed(id);
      return;
    }
    if (deck.loop) this.loopOff(id);
    if (deck.playing && deck.hotCueHeld === null) {
      const at = this.now() + AUDIO.startLead;
      this.jumpAt(id, this.quantize ? this.keepPhase(id, cue.time, at) : cue.time, at);
      this.act(id, 'jump', index);
    } else {
      this.startAt(id, cue.time, this.now());
      deck.hotCueHeld = index;
    }
    this.changed(id);
  }

  hotCueUp(id: DeckId, index: number): void {
    const deck = this.decks[id];
    if (deck.hotCueHeld !== index) return;
    const cue = deck.hotCues[index];
    if (deck.playing && cue) this.halt(id, cue.time);
    deck.hotCueHeld = null;
  }

  deleteHotCue(id: DeckId, index: number): void { this.decks[id].hotCues[index] = null; this.changed(id); }

  setHotCue(id: DeckId, index: number, time = this.position(id)): void {
    this.decks[id].hotCues[index] = { time: this.snap(id, time) };
    this.changed(id);
  }

  savedLoop(id: DeckId, index: number): void {
    const deck = this.decks[id];
    if (!deck.track) return;
    const saved = deck.savedLoops[index];
    if (!saved) {
      const start = deck.loop?.start ?? this.snap(id, this.position(id));
      deck.savedLoops[index] = { start, beats: deck.loop?.beats ?? deck.loopBeats };
      this.changed(id);
      return;
    }
    if (deck.loop && Math.abs(deck.loop.start - saved.start) < 0.005) { this.loopOff(id); return; }
    this.setLoop(id, saved.start, saved.beats, false);
    if (deck.playing) {
      const at = this.now() + AUDIO.startLead;
      this.jumpAt(id, this.keepPhase(id, saved.start, at), at);
    } else this.place(id, saved.start);
    this.act(id, 'loop');
  }

  deleteSavedLoop(id: DeckId, index: number): void { this.decks[id].savedLoops[index] = null; this.changed(id); }

  beatjump(id: DeckId, beats: number): void {
    const deck = this.decks[id];
    const grid = this.grid(id);
    if (!deck.track || !grid) return;
    const at = deck.playing ? this.now() + AUDIO.startLead : this.now();
    const goal = timeAt(grid, beatAt(grid, this.position(id, at)) + beats);
    if (goal < 0 || goal > deck.track.duration) return;
    if (deck.loop) {
      const { start, end, beats: size } = deck.loop;
      this.setLoopTimes(id, timeAt(grid, beatAt(grid, start) + beats), timeAt(grid, beatAt(grid, end) + beats), size, deck.roll !== null);
    }
    if (deck.playing) { this.jumpAt(id, goal, at); this.act(id, 'jump'); } else this.place(id, goal);
    this.changed(id);
  }

  // ---- mixer

  setKnob(id: DeckId, knob: Knob, value: number): void { this.decks[id].knobs[knob] = clamp(value, 0, 1); this.applyStrip(id); }
  setVolume(id: DeckId, value: number): void { this.decks[id].volume = clamp(value, 0, 1); this.applyStrip(id); }
  setPfl(id: DeckId, on: boolean): void { this.decks[id].pfl = on; this.applyStrip(id); this.changed(id); }
  setCrossfader(value: number): void { this.glide = null; this.crossfader = clamp(value, 0, 1); this.applyMix(); }
  glideCrossfader(to: number, seconds = 1.2): void { this.glide = { to, speed: Math.max(0.05, Math.abs(to - this.crossfader)) / seconds }; }
  setCurve(curve: CrossfaderCurve): void { this.curve = curve; this.applyMix(); this.changed(null); }
  cutCrossfader(on: boolean, deck = this.cutDeck): void { this.crossfaderCut = on; this.cutDeck = deck; this.applyMix(); }
  setMaster(value: number): void { this.master = clamp(value, 0, 1); this.applyMaster(); }
  setPreviewLevel(value: number): void { this.previewLevel = clamp(value, 0, 1); this.applyMaster(); }
  setOutput(mode: OutputMode): void { this.output = mode; this.applyMaster(); this.changed(null); }

  private applyMaster(): void { this.backend.master(trimGain(this.master) * MASTER_DEFAULT, faderGain(this.previewLevel), this.output); }
  private applyMix(): void { for (const id of DECKS) this.applyStrip(id); }

  /** Fader times crossfader: how much of a deck reaches the room. */
  level(id: DeckId): number {
    const cross = this.crossfaderCut && id === this.cutDeck ? 0 : crossfaderGain(this.crossfader, id, this.curve);
    return faderGain(this.decks[id].volume) * cross;
  }

  /** Level of the track plus its gain knob in dB. The fader is ignored on purpose. */
  loudness(id: DeckId): number {
    const deck = this.decks[id];
    return (deck.track?.analysis?.loudness ?? -14) + gainToDb(trimGain(deck.knobs.gain));
  }

  /** How open the bass of a deck is, from the low knob, the high-pass side of the filter and the bass stem. */
  bassOpen(id: DeckId): number {
    const deck = this.decks[id];
    if (deck.hasStems && !deck.stems.bass && !deck.drums.kick) return 0;
    const { highpass } = filterSetting(deck.knobs.filter);
    return eqGain(deck.knobs.low) * Math.min(1, (90 / Math.max(90, highpass)) ** 2);
  }

  private stripSettings(id: DeckId): StripSettings {
    const deck = this.decks[id];
    const filter = filterSetting(deck.knobs.filter);
    const beat = 60 / (this.bpm(id) ?? 120);
    const { name, on, amount, length } = deck.effect;
    return {
      gain: trimGain(deck.knobs.gain), high: eqGain(deck.knobs.high), mid: eqGain(deck.knobs.mid), low: eqGain(deck.knobs.low),
      lowpass: filter.lowpass, highpass: filter.highpass, volume: this.level(id),
      preview: deck.pfl || this.sandbox ? (this.sandbox ? this.level(id) : 1) : 0, room: this.sandbox ? 0 : 1,
      flanger: { on: on && name === 'flanger', amount, seconds: length * 16 * beat },
      echo: { on: on && name === 'echo', amount, seconds: clamp(length * beat, 0.02, 5.5) },
      reverb: { on: on && name === 'reverb', amount, size: length },
      dry: !deck.echoOut,
    };
  }

  private applyStrip(id: DeckId): void { this.backend.strip(id, this.stripSettings(id)); }

  // ---- effects, stems, sampler

  setEffect(id: DeckId, change: Partial<Effect>): void {
    const deck = this.decks[id];
    const was = deck.effect;
    deck.effect = { ...was, ...change };
    const next = deck.effect;
    const rang = was.on && (was.name === 'echo' || was.name === 'reverb');
    const rings = next.on && (next.name === 'echo' || next.name === 'reverb');
    if (rang && !rings) deck.tailUntil = this.now() + JUDGE.effectTailSeconds;
    if (deck.echoOut && !next.on) deck.echoOut = false;
    this.send(id, { type: 'gate', on: next.on && next.name === 'cut', amount: next.amount, beats: clamp(next.length, 1 / 16, 4) });
    this.applyStrip(id);
    this.changed(id);
  }

  setStem(id: DeckId, stem: StemName, on: boolean): void {
    const deck = this.decks[id];
    if (!deck.hasStems) return;
    deck.stems[stem] = on;
    if (stem === 'drums') { deck.drums = { kick: on, hihat: on }; this.sendParts(id, id); } else this.send(id, { type: 'stem', stem, gain: on ? 1 : 0 });
    this.act(id, 'stem');
    this.changed(id);
  }

  /** The kick, or everything of the drums above it. With both off the drums are off. */
  setDrum(id: DeckId, drum: DrumName, on: boolean): void {
    const deck = this.decks[id];
    if (!deck.hasStems) return;
    deck.drums[drum] = on;
    deck.stems.drums = deck.drums.kick || deck.drums.hihat;
    this.sendParts(id, id);
    this.act(id, 'stem');
    this.changed(id);
  }

  setPart(id: DeckId, part: PartName, on: boolean): void { if (part === 'kick' || part === 'hihat') this.setDrum(id, part, on); else this.setStem(id, part, on); }
  partOn(id: DeckId, part: PartName): boolean { const { stems, drums } = this.decks[id]; return part === 'kick' || part === 'hihat' ? drums[part] : stems[part]; }

  /** Which parts of a deck are heard, for the deck itself or for the hidden one that stands in for it. */
  private sendParts(id: DeckId, player: Player): void {
    const { stems, drums } = this.decks[id];
    for (const stem of STEMS) this.send(player, { type: 'stem', stem, gain: stems[stem] ? 1 : 0 });
    // While the drums fade out they stay as they are, so that the other half is not heard for a moment.
    if (stems.drums) for (const drum of DRUMS) this.send(player, { type: 'drum', drum, gain: drums[drum] ? 1 : 0 });
  }

  /** Exactly these parts are heard and no others. */
  hears(id: DeckId, wanted: readonly PartName[]): boolean {
    const { stems, drums } = this.decks[id];
    const all = wanted.includes('drums');
    return STEMS.every((s) => s === 'drums' || stems[s] === wanted.includes(s)) && DRUMS.every((d) => drums[d] === (all || wanted.includes(d)));
  }

  /** Solo a stem, or bring everything back when it is already alone. */
  onlyStem(id: DeckId, part: PartName): void {
    const alone = this.hears(id, [part]);
    for (const s of STEMS) this.setStem(id, s, alone || s === part);
    if (!alone && (part === 'kick' || part === 'hihat')) this.setDrum(id, part, true);
  }

  /** The song without its singer, or all of it when that is what is heard already. */
  instrumental(id: DeckId): void {
    const already = this.hears(id, ['drums', 'bass', 'melody']);
    for (const s of STEMS) this.setStem(id, s, already || s !== 'vocal');
  }

  stemsOn(id: DeckId): boolean {
    const deck = this.decks[id];
    return !deck.hasStems || STEMS.some((s) => deck.stems[s]);
  }

  playSample(slot: number, gain = 1): void {
    this.backend.sample(slot, gain);
    this.emit('sample', { slot, time: this.now() });
  }

  // ---- sandbox: try the next mix in the preview ear while the room keeps hearing the current one

  enterSandbox(): boolean {
    if (this.sandbox) return true;
    const house = DECKS.filter((id) => this.decks[id].playing).sort((a, b) => this.level(b) - this.level(a))[0];
    if (house === undefined) return false;
    const audio = this.audio[house];
    if (!audio) return false;
    const now = this.now();
    this.saved = { crossfader: this.crossfader, decks: DECKS.map((id) => ({ deck: structuredClone(this.decks[id]), position: this.position(id, now) })) };
    this.house = { ...this.stripSettings(house), preview: 0, room: 1 };
    this.backend.strip(2, this.house);
    this.send(2, { type: 'load', parts: audio.parts, length: audio.length });
    this.sendParts(house, 2);
    this.send(2, { type: 'rate', value: this.rate(house) });
    this.send(2, { type: 'grid', grid: this.grid(house) });
    const loop = this.decks[house].loop;
    const at = this.now() + 0.05;
    this.send(2, { type: 'play', position: this.samples(this.position(house, at)) }, at);
    if (loop) this.send(2, { type: 'loop', start: this.samples(loop.start), end: this.samples(loop.end), slip: false }, at);
    this.models[2] = { ...this.models[house]!, position: this.samples(this.position(house, at)), time: at };
    this.sandbox = { house };
    for (const id of DECKS) this.applyStrip(id);
    this.changed(null);
    return true;
  }

  /** Back to the room: the deck the crowd hears takes over again exactly where it is now. */
  leaveSandbox(): void {
    if (!this.sandbox || !this.saved) return;
    const house = this.sandbox.house;
    const at = this.now() + 0.05;
    const position = this.position(2, at);
    const kept = this.saved;
    this.sandbox = null;
    this.saved = null;
    this.glide = null;
    this.crossfader = kept.crossfader;
    for (const { deck, position: before } of kept.decks) {
      const id = deck.id;
      const same = this.decks[id].track?.id === deck.track?.id;
      if (!same) continue;
      const tracks = this.decks[id].track;
      Object.assign(this.decks[id], deck, { track: tracks, mode: 'normal', cueHeld: false, hotCueHeld: null });
      this.send(id, { type: 'loopOff', back: false });
      this.setRate(id, deck.pitch);
      this.sendParts(id, id);
      if (id === house) {
        this.startAt(id, position, at);
        if (deck.loop) this.setLoopTimes(id, deck.loop.start, deck.loop.end, deck.loop.beats, false);
      } else this.halt(id, before);
    }
    for (const id of DECKS) this.applyStrip(id);
    this.send(2, { type: 'pause' }, at);
    this.send(2, { type: 'unload' }, at + 0.02);
    this.changed(null);
  }
}
