import { addAnchor, beatAt, countFrom, scaleGrid, setBarStart, shiftGrid, timeAt } from '@/shared/music';
import { FIX } from '@/shared/tuning';
import { other, type BeatsPerBar, type DeckId, type Grid } from '@/shared/types';
import type { Desk } from './desk';

/** Repairs the beatgrid of the song on a deck: tempo, the one, small shifts and anchors for tempos that move. */
export class GridEditor {
  metronome = false;
  taps: number[] = [];
  private lastClick = -Infinity;
  /** The click reaches both ears, not only the preview. */
  protected loud = false;

  constructor(protected readonly desk: Desk, readonly deck: DeckId) {}

  get grid(): Grid | null { return this.desk.engine.grid(this.deck); }
  /** Where the needle is. While the song plays, the player answers to what they heard, and that left the desk a moment ago. */
  protected here(): number {
    const { engine } = this.desk;
    return engine.position(this.deck) - (engine.decks[this.deck].playing ? this.desk.host.lag() * engine.rate(this.deck) : 0);
  }
  protected set(grid: Grid): void { this.lastClick = -Infinity; this.desk.setGrid(this.deck, grid); }
  /** The panel closes. */
  leave(): void { /* nothing to put back */ }

  halve(): void { if (this.grid && this.grid.bpm > 50) this.set(scaleGrid(this.grid, 0.5)); }
  double(): void { if (this.grid && this.grid.bpm < 200) this.set(scaleGrid(this.grid, 2)); }
  shift(ms: number): void { if (this.grid) this.set(shiftGrid(this.grid, ms / 1000)); }
  oneIsHere(): void { if (this.grid) this.set(setBarStart(this.grid, this.here())); }
  anchorHere(): void { if (this.grid) this.set(addAnchor(this.grid, this.here())); }

  setBeats(beatsPerBar: BeatsPerBar): void { if (this.grid) this.set({ ...this.grid, beatsPerBar }); }

  setBpm(bpm: number): void {
    const { grid } = this;
    if (!grid || !Number.isFinite(bpm) || bpm < 40 || bpm > 240) return;
    const start = timeAt(grid, 0);
    this.set({ ...grid, bpm, anchors: [{ beat: 0, time: start }] });
  }

  clearAnchors(): void { if (this.grid) this.set({ ...this.grid, anchors: this.grid.anchors.slice(0, 1) }); }

  /** Tap along while the song plays. From the fourth tap on, the grid follows the player. */
  tap(): number {
    const time = this.here();
    const last = this.taps[this.taps.length - 1];
    if (last !== undefined && (time < last || time - last > 2)) this.taps = [];
    this.taps.push(time);
    if (this.taps.length >= 4) this.follow();
    return this.taps.length;
  }

  /** The best straight line through all taps is steadier than any single gap. */
  protected line(): { bpm: number; first: number } {
    const n = this.taps.length;
    const meanI = (n - 1) / 2;
    const meanT = this.taps.reduce((a, b) => a + b, 0) / n;
    let top = 0, bottom = 0;
    this.taps.forEach((t, i) => { top += (i - meanI) * (t - meanT); bottom += (i - meanI) ** 2; });
    let bpm = (60 * bottom) / top;
    if (Math.abs(bpm - Math.round(bpm)) < 0.35) bpm = Math.round(bpm);
    return { bpm, first: meanT - meanI * (60 / bpm) };
  }

  protected follow(): void {
    if (!this.grid) return;
    const { bpm, first } = this.line();
    this.set({ ...this.grid, bpm, anchors: [{ beat: 0, time: first }] });
  }

  /** Clicks over the song in the preview ear, so the player can hear whether the grid is right. */
  tick(): void {
    const { engine } = this.desk;
    const { grid } = this;
    const state = engine.decks[this.deck];
    if (!this.metronome || !grid || !state.playing || state.mode !== 'normal') return;
    const now = engine.now();
    const position = engine.position(this.deck, now);
    const next = Math.ceil(beatAt(grid, position));
    if (next === this.lastClick) return;
    const at = now + (timeAt(grid, next) - position) / engine.rate(this.deck);
    if (at - now > 0.12) return;
    this.lastClick = next;
    engine.backend.click(at, ((next % grid.beatsPerBar) + grid.beatsPerBar) % grid.beatsPerBar === 0, this.loud);
  }
}

export type FixState = 'ready' | 'tapping' | 'looking' | 'found' | 'by taps';

/**
 * "Beat off?": the short way for a song whose lamps, waveform or Sync do not match what the player hears. The song plays alone with
 * a click on every beat. They tap along, and the app looks for the exact beat of the whole song near their taps.
 */
export class BeatFix extends GridEditor {
  state: FixState = 'ready';
  private readonly before: { grid: Grid; checked: boolean } | null;
  private readonly mix: { crossfader: number; volume: number; position: number; playing: boolean };
  /** The player changed something, so a drill that runs has to begin again. */
  changed = false;
  private closed = false;

  constructor(desk: Desk, deck: DeckId) {
    super(desk, deck);
    this.loud = true;
    this.metronome = true;
    const { engine } = desk;
    const { track, volume, playing } = engine.decks[deck];
    this.before = track?.analysis ? { grid: track.analysis.grid, checked: track.gridChecked } : null;
    this.mix = { crossfader: engine.crossfader, volume, position: engine.position(deck), playing };
    engine.pause(other(deck));
    engine.setCrossfader(deck);
    engine.setVolume(deck, 1);
    if (track && !playing) engine.play(deck);
  }

  /** Also in a drill, where the deck holds a copy of the song, the repair is for good. */
  protected override set(grid: Grid): void { this.changed = true; this.desk.setGrid(this.deck, grid, true); }

  get title(): string { return this.desk.engine.decks[this.deck].track?.title ?? ''; }

  override tap(): number {
    if (this.state === 'looking') return this.taps.length;
    const { engine } = this.desk;
    if (!engine.decks[this.deck].playing) { engine.play(this.deck); this.taps = []; return 0; }
    // The click would lead the hand to the very beat that is wrong.
    this.metronome = false;
    const n = super.tap();
    this.state = 'tapping';
    if (n >= FIX.taps) void this.look();
    return n;
  }
  protected override follow(): void { /* the song is searched once all taps are there */ }

  private async look(): Promise<void> {
    const track = this.desk.engine.decks[this.deck].track;
    const { bpm, first } = this.line();
    const time = first + (Math.floor(this.taps.length / 2) * 60) / bpm;
    this.state = 'looking';
    this.desk.changed();
    const found = track ? await this.desk.library.listen(track.id, { bpm, time }) : null;
    if (this.closed) return;
    if (found && Math.abs(found.grid.bpm / bpm - 1) < FIX.near) { this.set(found.grid); this.state = 'found'; } else { super.follow(); this.state = 'by taps'; }
    this.taps = [];
    this.metronome = true;
    this.desk.changed();
  }

  /** The beat the player hears right now is the first of the bar. The beats themselves stay where they are. */
  one(): void { if (this.grid) this.set(countFrom(this.grid, this.here())); }
  /** The click falls between the beats. */
  halfBeat(): void { if (this.grid) this.set(shiftGrid(this.grid, 30 / this.grid.bpm)); }

  undo(): void {
    if (!this.before) return;
    this.desk.setGrid(this.deck, this.before.grid, true);
    this.desk.checkGrid(this.deck, this.before.checked);
    this.changed = false;
    this.state = 'ready';
    this.taps = [];
    this.metronome = true;
  }

  /** "Sounds right". */
  done(): void { this.desk.checkGrid(this.deck, true); this.desk.closePanel(); }

  override leave(): void {
    this.closed = true;
    const { engine } = this.desk;
    if (!engine.decks[this.deck].track) return;
    if (!this.mix.playing) { engine.pause(this.deck); if (this.changed) this.desk.freshCue(this.deck); else engine.seek(this.deck, this.mix.position); }
    engine.setCrossfader(this.mix.crossfader);
    engine.setVolume(this.deck, this.mix.volume);
  }
}
