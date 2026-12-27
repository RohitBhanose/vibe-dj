import { addAnchor, beatAt, scaleGrid, setBarStart, shiftGrid, timeAt } from '@/shared/music';
import type { BeatsPerBar, DeckId, Grid } from '@/shared/types';
import type { Desk } from './desk';

/** Repairs the beatgrid of the song on a deck: tempo, the one, small shifts and anchors for tempos that move. */
export class GridEditor {
  metronome = false;
  taps: number[] = [];
  private lastClick = -Infinity;

  constructor(private readonly desk: Desk, readonly deck: DeckId) {}

  get grid(): Grid | null { return this.desk.engine.grid(this.deck); }
  /** Where the needle is. While the song plays, he answers to what he heard, and that left the desk a moment ago. */
  private here(): number {
    const { engine } = this.desk;
    return engine.position(this.deck) - (engine.decks[this.deck].playing ? this.desk.host.lag() * engine.rate(this.deck) : 0);
  }
  private set(grid: Grid): void { this.lastClick = -Infinity; this.desk.setGrid(this.deck, grid); }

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

  /** Tap along while the song plays. From the fourth tap on, the grid follows him. */
  tap(): number {
    const time = this.here();
    const last = this.taps[this.taps.length - 1];
    if (last !== undefined && (time < last || time - last > 2)) this.taps = [];
    this.taps.push(time);
    if (this.taps.length >= 4 && this.grid) {
      // The best straight line through all taps is steadier than any single gap.
      const n = this.taps.length;
      const meanI = (n - 1) / 2;
      const meanT = this.taps.reduce((a, b) => a + b, 0) / n;
      let top = 0, bottom = 0;
      this.taps.forEach((t, i) => { top += (i - meanI) * (t - meanT); bottom += (i - meanI) ** 2; });
      const beat = top / bottom;
      let bpm = 60 / beat;
      if (Math.abs(bpm - Math.round(bpm)) < 0.35) bpm = Math.round(bpm);
      const first = meanT - meanI * (60 / bpm);
      this.set({ ...this.grid, bpm, anchors: [{ beat: 0, time: first }] });
    }
    return this.taps.length;
  }

  /** Clicks over the song in the preview ear, so he can hear whether the grid is right. */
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
    engine.backend.click(at, ((next % grid.beatsPerBar) + grid.beatsPerBar) % grid.beatsPerBar === 0);
  }
}
