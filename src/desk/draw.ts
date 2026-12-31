import type { Engine } from '@/audio/engine';
import { SECONDS_PER_TURN } from '@/shared/curves';
import { beatAt, clamp, mod, phraseBeats, timeAt } from '@/shared/music';
import type { DeckId, Grid, Waveform } from '@/shared/types';

export const COLORS = {
  back: '#13100e', panel: '#1d1916', raised: '#2b2520', line: '#463d35', text: '#f0e7da', dim: '#a99d8e', game: '#f1d27a',
  deck: ['#6fbbea', '#f2836a'] as const,
};
const FONT = '"Archivo Variable", sans-serif';

/** Low, mid and high as deep, clear and pale shades of the deck's own colour, so colour keeps its meaning. */
const BANDS: readonly (readonly [string, string, string])[] = [['#2f6f9b', '#6fbbea', '#e3f3fc'], ['#a34a36', '#f2836a', '#fde9e2']];

const TILE = 1024;

/** Pre-drawn pieces of a waveform. Columns are fixed audio steps, so a scrolling waveform does not shimmer. */
class Tiles {
  private readonly cache = new Map<number, OffscreenCanvas>();
  private wave: Waveform | null = null;
  private height = 0;

  constructor(private readonly deck: DeckId) {}

  get(wave: Waveform, height: number, index: number): OffscreenCanvas {
    if (wave !== this.wave || height !== this.height) { this.cache.clear(); this.wave = wave; this.height = height; }
    let tile = this.cache.get(index);
    if (tile) { this.cache.delete(index); this.cache.set(index, tile); return tile; }
    tile = new OffscreenCanvas(TILE, height);
    const ctx = tile.getContext('2d')!;
    const up = this.deck === 0;
    for (const band of [0, 1, 2]) {
      ctx.fillStyle = BANDS[this.deck]![band]!;
      const reach = [1, 0.82, 0.6][band]!;
      // A bass note swings about 120 times a second. Letting its height fall slowly shows the note, not the swinging.
      const fall = [0.955, 0.93, 0.88][band]!;
      let v = 0;
      for (let x = -12; x < TILE; x++) {
        v = Math.max(wave.bands[(index * TILE + x) * 3 + band] ?? 0, v * fall);
        if (x < 0) continue;
        const h = Math.round(Math.min(1, (v / 255) * 1.75) ** 1.2 * height * 0.94 * reach);
        if (h > 0) ctx.fillRect(x, up ? height - h : 0, 1, h);
      }
    }
    this.cache.set(index, tile);
    if (this.cache.size > 14) this.cache.delete(this.cache.keys().next().value!);
    return tile;
  }
}

const label = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size = 12, weight = 600): void => {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
};

/** Both waveforms back to back on one line, scrolling past a fixed needle. When the kicks meet, the beats match. */
export class RhythmPainter {
  private readonly tiles = [new Tiles(0), new Tiles(1)] as const;

  paint(ctx: CanvasRenderingContext2D, width: number, height: number, ratio: number, engine: Engine, waves: readonly (Waveform | null)[], preview: readonly (Grid | null)[] = [null, null]): void {
    ctx.fillStyle = COLORS.back;
    ctx.fillRect(0, 0, width, height);
    const now = engine.now();
    const lane = Math.floor((height - 2) / 2);
    const perSecond = clamp(width / 9.5, 110, 210);
    for (const deck of [0, 1] as const) {
      const state = engine.decks[deck];
      const top = deck === 0 ? 0 : height - lane;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, width, lane);
      ctx.clip();
      if (state.track) this.lane(ctx, deck, engine, waves[deck] ?? null, preview[deck] ?? engine.grid(deck), now, width, top, lane, ratio, perSecond / Math.max(0.3, engine.rate(deck)));
      ctx.restore();
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(0, lane, width, 2);
    ctx.fillStyle = COLORS.text;
    ctx.fillRect(Math.round(width / 2) - 1, 0, 2, height);
  }

  private lane(ctx: CanvasRenderingContext2D, deck: DeckId, engine: Engine, wave: Waveform | null, grid: Grid | null, now: number, width: number, top: number, lane: number, ratio: number, scale: number): void {
    const state = engine.decks[deck];
    const color = COLORS.deck[deck];
    const position = engine.heard(deck, now);
    const x = (time: number): number => width / 2 + (time - position) * scale;
    const from = position - width / 2 / scale;
    const to = position + width / 2 / scale;

    if (state.loop) {
      ctx.fillStyle = `${color}38`;
      ctx.fillRect(x(state.loop.start), top, (state.loop.end - state.loop.start) * scale, lane);
    }
    if (wave) {
      const tileSeconds = (TILE * wave.step) / wave.sampleRate;
      const last = Math.floor(wave.bands.length / 3 / TILE);
      const pixels = Math.round(lane * ratio);
      for (let i = Math.max(0, Math.floor(from / tileSeconds)); i <= Math.min(last, Math.floor(to / tileSeconds)); i++) {
        ctx.drawImage(this.tiles[deck].get(wave, pixels, i), x(i * tileSeconds), top, tileSeconds * scale + 0.5, lane);
      }
    }
    ctx.fillStyle = `${COLORS.back}b0`;
    if (from < 0) ctx.fillRect(0, top, x(0), lane);

    const outer = deck === 0 ? top : top + lane;
    const tick = (at: number, length: number, w: number, style: string): void => { ctx.fillStyle = style; ctx.fillRect(Math.round(at * ratio) / ratio - w / 2, deck === 0 ? outer : outer - length, w, length); };
    if (grid) {
      const phrase = phraseBeats(grid);
      const first = Math.ceil(beatAt(grid, Math.max(0, from)));
      const end = beatAt(grid, Math.min(to, state.track!.duration));
      for (let beat = first; beat <= end; beat++) {
        const at = x(timeAt(grid, beat));
        if (mod(beat, phrase) === 0) {
          tick(at, lane, 2, color);
          const text = `Phrase ${Math.floor(beat / phrase) + 1}`;
          ctx.font = `600 12px ${FONT}`;
          const w = ctx.measureText(text).width + 10;
          ctx.fillStyle = color;
          ctx.fillRect(at + 1, deck === 0 ? top : top + lane - 18, w, 18);
          label(ctx, text, at + 6, deck === 0 ? top + 13 : top + lane - 5, COLORS.back);
        } else if (mod(beat, grid.beatsPerBar) === 0) tick(at, Math.min(24, lane * 0.32), 1.5, `${COLORS.text}cc`);
        else tick(at, Math.min(10, lane * 0.14), 1, `${COLORS.text}77`);
      }
    }
    // Flags stand on the seam side, away from the phrase numbers.
    const inner = deck === 0 ? top + lane : top;
    const flag = (time: number, text: string, style: string): void => {
      if (time < from - 1 || time > to) return;
      const at = x(time);
      ctx.fillStyle = style;
      ctx.fillRect(at - 1, top, 2, lane);
      ctx.fillRect(at, deck === 0 ? inner - 17 : inner + 1, text === 'Cue' ? 28 : 16, 16);
      label(ctx, text, at + 4, deck === 0 ? inner - 5 : inner + 13, COLORS.back, 12, 700);
    };
    flag(state.cue, 'Cue', COLORS.text);
    state.hotCues.forEach((cue, i) => { if (cue) flag(cue.time, String(i + 1), color); });
    if (state.loopIn !== null) flag(state.loopIn, 'In', color);
  }
}

/** The whole song in one strip: where the player is, what comes, and their marks. */
export class OverviewPainter {
  private cache: OffscreenCanvas | null = null;
  private key: unknown[] = [];

  constructor(private readonly deck: DeckId) {}

  paint(ctx: CanvasRenderingContext2D, width: number, height: number, ratio: number, engine: Engine, wave: Waveform | null): void {
    const state = engine.decks[this.deck];
    const color = COLORS.deck[this.deck];
    ctx.fillStyle = COLORS.back;
    ctx.fillRect(0, 0, width, height);
    if (!state.track) return;
    const { duration } = state.track;
    const key = [wave, width, height, ratio];
    if (wave && key.some((k, i) => k !== this.key[i])) { this.cache = this.draw(wave, Math.round(width * ratio), Math.round(height * ratio)); this.key = key; }
    if (wave && this.cache) ctx.drawImage(this.cache, 0, 0, width, height);
    const x = (time: number): number => (time / duration) * width;
    const position = engine.heard(this.deck);
    ctx.fillStyle = `${COLORS.back}a8`;
    ctx.fillRect(0, 0, x(position), height);
    if (state.loop) { ctx.fillStyle = `${color}66`; ctx.fillRect(x(state.loop.start), 0, Math.max(3, x(state.loop.end) - x(state.loop.start)), height); }
    ctx.fillStyle = COLORS.dim;
    ctx.fillRect(x(state.cue) - 1, height - 7, 3, 7);
    ctx.fillStyle = color;
    state.hotCues.forEach((cue) => { if (cue) ctx.fillRect(x(cue.time) - 1, 0, 3, 7); });
    ctx.fillStyle = COLORS.text;
    ctx.fillRect(clamp(x(position) - 1, 0, width - 2), 0, 2, height);
  }

  private draw(wave: Waveform, width: number, height: number): OffscreenCanvas {
    const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
    const ctx = canvas.getContext('2d')!;
    const steps = wave.bands.length / 3;
    const mid = height / 2;
    for (const band of [0, 1, 2]) {
      ctx.fillStyle = BANDS[this.deck]![band]!;
      for (let x = 0; x < width; x++) {
        const a = Math.floor((x / width) * steps), b = Math.max(a + 1, Math.floor(((x + 1) / width) * steps));
        let sum = 0;
        for (let i = a; i < b; i++) sum += wave.bands[i * 3 + band]!;
        const h = ((sum / (b - a)) / 255) * height * [1.35, 0.95, 0.6][band]!;
        ctx.fillRect(x, mid - h / 2, 1, h);
      }
    }
    return canvas;
  }
}

/** A platter with a marker that turns once every 1.8 seconds, like a record. */
export class JogPainter {
  private plate: OffscreenCanvas | null = null;
  constructor(private readonly deck: DeckId) {}

  paint(ctx: CanvasRenderingContext2D, size: number, ratio: number, engine: Engine): void {
    const state = engine.decks[this.deck];
    const color = COLORS.deck[this.deck];
    const pixels = Math.round(size * ratio);
    if (!this.plate || this.plate.width !== pixels) this.plate = this.draw(pixels);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(this.plate, 0, 0, size, size);
    const c = size / 2;
    const angle = (engine.heard(this.deck) / SECONDS_PER_TURN) * Math.PI * 2 - Math.PI / 2;
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(angle);
    ctx.lineCap = 'round';
    ctx.strokeStyle = state.track ? color : COLORS.line;
    ctx.lineWidth = Math.max(3, size * 0.026);
    ctx.beginPath();
    ctx.moveTo(size * 0.2, 0);
    ctx.lineTo(size * 0.375, 0);
    ctx.stroke();
    ctx.restore();
    // The ring around the rim is the part the player may lean on. It lights up while they do.
    if (state.bend !== 0 || state.mode === 'scratch') {
      ctx.strokeStyle = color;
      ctx.lineWidth = size * 0.03;
      ctx.beginPath();
      ctx.arc(c, c, state.mode === 'scratch' ? size * 0.385 : size * 0.47, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private draw(size: number): OffscreenCanvas {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d')!;
    const c = size / 2;
    const disc = (r: number, fill: string | CanvasGradient): void => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(c, c, r * size, 0, Math.PI * 2); ctx.fill(); };
    disc(0.498, '#0c0a08');
    const rim = ctx.createLinearGradient(0, 0, 0, size);
    rim.addColorStop(0, '#4b4139');
    rim.addColorStop(1, '#2a241f');
    disc(0.49, rim);
    ctx.fillStyle = '#17130f';
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(c + Math.cos(a) * size * 0.45, c + Math.sin(a) * size * 0.45, size * 0.0085, 0, Math.PI * 2);
      ctx.fill();
    }
    disc(0.41, '#0f0c0a');
    ctx.strokeStyle = '#231d18';
    ctx.lineWidth = Math.max(1, size / 300);
    for (let r = 0.2; r < 0.4; r += 0.0165) { ctx.beginPath(); ctx.arc(c, c, r * size, 0, Math.PI * 2); ctx.stroke(); }
    disc(0.155, BANDS[this.deck]![0]!);
    disc(0.024, '#0f0c0a');
    return canvas;
  }
}

/** Segments from quiet to the red line. The last two are the ones to stay out of. */
export function paintMeter(ctx: CanvasRenderingContext2D, width: number, height: number, level: number, hold: number, color: string, across = false): void {
  ctx.clearRect(0, 0, width, height);
  const length = across ? width : height;
  const count = Math.max(8, Math.round(length / 7));
  const size = length / count;
  const place = (v: number): number => clamp(1 + (20 * Math.log10(Math.max(1e-4, v))) / 42, 0, 1) * count;
  const lit = place(level);
  const top = Math.ceil(place(hold)) - 1;
  for (let i = 0; i < count; i++) {
    const on = i < lit || (i === top && hold > 0.01);
    const hot = i >= count - 2;
    ctx.fillStyle = on ? (hot ? COLORS.text : color) : '#2a241f';
    if (across) ctx.fillRect(i * size, 0, size - 2, height);
    else ctx.fillRect(0, height - (i + 1) * size + 1, width, size - 2);
  }
}
