import { clamp, mod } from '@/shared/music';
import { Fft } from './fft';

const HOP = 256;
const SIZE = 1024;
/** Faster music is counted in half time, as DJs do. */
const SLOWEST = 65, FASTEST = 165;
/** Where somebody tapped along, the tempo lies within this share of the taps, also beyond the usual limits. */
const TAPPED = 0.04;

/** How much new sound begins at each moment, over all pitches alike. A hi-hat, a voice and a kick each leave a mark. */
export interface Flux { rate: number; /** Seconds from the start of the file to frame 0. */ lag: number; data: Float32Array; /** Jumps in loudness between 1.5 and 5 kHz, where a snare or a clap stands out from everything else. */ snare: Float32Array }

export function flux(mono: Float32Array, sampleRate: number): Flux {
  const frames = Math.max(0, Math.floor((mono.length - SIZE) / HOP));
  const rise = new Float32Array(frames);
  const fft = new Fft(SIZE);
  const bins = SIZE / 2 + 1;
  let before = new Float32Array(bins), a = new Float32Array(bins), b = new Float32Array(bins);
  const step = (now: Float32Array, was: Float32Array): number => { let sum = 0; for (let k = 1; k < bins; k++) { const d = now[k]! - was[k]!; if (d > 0) sum += d; } return sum; };
  const crack = new Float32Array(frames);
  const [low, high] = [Math.round((1500 * SIZE) / sampleRate), Math.round((5000 * SIZE) / sampleRate)];
  const loud = (now: Float32Array): number => { let sum = 0; for (let k = low; k < high; k++) sum += now[k]!; return sum; };
  for (let f = 0; f < frames; f += 2) {
    fft.forwardPair(mono, f * HOP, (f + 1) * HOP, a, b);
    crack[f] = loud(a);
    if (f + 1 < frames) crack[f + 1] = loud(b);
    for (let k = 1; k < bins; k++) { a[k] = Math.log(1 + 200 * a[k]!); b[k] = Math.log(1 + 200 * b[k]!); }
    if (f > 0) rise[f] = step(a, before);
    if (f + 1 < frames) rise[f + 1] = step(b, a);
    [before, a, b] = [b, before, a];
  }
  const rate = sampleRate / HOP;
  // Above the mean of the half second around it, so that loud passages do not outweigh the rest.
  const half = Math.round(rate / 4);
  const data = new Float32Array(frames);
  let sum = 0;
  for (let i = 0; i < Math.min(half, frames); i++) sum += rise[i]!;
  for (let i = 0; i < frames; i++) {
    if (i + half < frames) sum += rise[i + half]!;
    if (i - half - 1 >= 0) sum -= rise[i - half - 1]!;
    data[i] = Math.max(0, rise[i]! - sum / (2 * half + 1));
  }
  const snare = crack.map((v, k) => (k < 5 ? 0 : Math.max(0, v - crack[k - 5]!)));
  return { rate, lag: SIZE / 2 / sampleRate, data, snare };
}

const at = (data: ArrayLike<number>, position: number): number => {
  const i = Math.floor(position), f = position - i;
  return i < 0 || i + 1 >= data.length ? 0 : data[i]! * (1 - f) + data[i + 1]! * f;
};

/** Steps of a quarter of a percent from the slowest to the fastest tempo. */
const STEP = 0.0025;
const STATES = Math.ceil(Math.log(FASTEST / SLOWEST) / STEP) + 1;
const WINDOW = 4096;
const WINDOW_HOP = 1378;
const FOLD = 48;
/** How far the tempo of music lies from 118 as a rule, in octaves. Wide, so that it only settles half against double. */
const USUAL = 118, SPREAD = 1;

/** The strongest spot of the beat, compared with the mean. 1 means that nothing repeats at this tempo. */
function contrast(data: Float32Array, from: number, to: number, beat: number): number {
  const sums = new Float64Array(FOLD), counts = new Float64Array(FOLD);
  let all = 0;
  const step = FOLD / beat;
  let p = 0;
  for (let i = from; i < to; i++) {
    const b = p | 0;
    sums[b]! += data[i]!; counts[b]!++; all += data[i]!;
    p += step; while (p >= FOLD) p -= FOLD;
  }
  if (all <= 0) return 1;
  let best = 0;
  const v = (b: number): number => sums[mod(b, FOLD)]! / Math.max(1, counts[mod(b, FOLD)]!);
  for (let b = 0; b < FOLD; b++) best = Math.max(best, v(b - 1) + 2 * v(b) + v(b + 1));
  return best / 4 / (all / (to - from));
}

/** One stretch of the song and how well each tempo explains it, 0 to 1. */
interface Look { at: number; score: Float32Array; bpm: Float32Array; weight: number }

function looks(f: Flux, beatsPerBar: number, tempoOf: (state: number) => number, tapped?: number): Look[] {
  const { data, rate } = f;
  const fft = new Fft(WINDOW * 2), piece = new Float32Array(WINDOW * 2);
  // Repeats after one beat, half a bar and one, two and four bars. At a wrong tempo, such as 4/3 of the right one, the bars do not come round.
  const spans = beatsPerBar === 4 ? [1, 2, 4, 8, 16] : [1, beatsPerBar, beatsPerBar, beatsPerBar * 2, beatsPerBar * 2];
  const worth = [0.7, 0.8, 1, 1, 0.7];
  const out: Look[] = [];
  const last = Math.max(0, data.length - WINDOW);
  for (let from = 0; ; from = Math.min(last, from + WINDOW_HOP)) {
    const to = Math.min(data.length, from + WINDOW);
    let mean = 0, power = 0;
    for (let i = from; i < to; i++) mean += data[i]!;
    mean /= Math.max(1, to - from);
    piece.fill(0);
    // Very loud hits count, but not alone.
    for (let i = from; i < to; i++) { const v = Math.min(data[i]!, mean * 12) - mean; piece[i - from] = v; power += v * v; }
    fft.forward(piece, 0, false);
    for (let k = 0; k < fft.size; k++) { fft.re[k] = fft.re[k]! ** 2 + fft.im[k]! ** 2; fft.im[k] = 0; }
    fft.inverse();
    const echo = (lag: number): number => {
      let top = 0;
      for (let d = -1; d <= 1; d += 0.5) { const p = lag + d; if (p < (to - from) * 0.8) top = Math.max(top, at(fft.re, p) / (1 - p / (to - from))); }
      return top / (power + 1e-9);
    };
    const score = new Float32Array(STATES), bpm = new Float32Array(STATES);
    let best = 0;
    for (let s = 0; s < STATES; s++) {
      for (let q = -1; q <= 1; q++) {
        const tempo = tempoOf(s + q / 3), beat = (60 * rate) / tempo;
        let sum = 0;
        spans.forEach((beats, i) => { sum += worth[i]! * echo(beat * beats); });
        if (sum > score[s]!) { score[s] = sum; bpm[s] = tempo; }
      }
      const usual = tapped ? (Math.abs(tempoOf(s) / tapped - 1) < TAPPED ? 1 : 0.02) : Math.exp(-0.5 * (Math.log2(tempoOf(s) / USUAL) / SPREAD) ** 2);
      score[s]! *= usual * (contrast(data, from, to, (60 * rate) / (bpm[s] || tempoOf(s))) - 0.8);
      if (score[s]! > best) best = score[s]!;
    }
    out.push({ at: (from + to) / 2, score, bpm, weight: mean * best });
    if (from >= last) break;
  }
  const usual = [...out.map((l) => l.weight)].sort((a, b) => a - b)[Math.floor(out.length * 0.6)] || 1;
  for (const l of out) { const top = Math.max(1e-9, ...l.score); for (let s = 0; s < STATES; s++) l.score[s]! /= top; l.weight = Math.min(1, l.weight / usual); }
  return out;
}

/** What it costs to say that the tempo changes: a little for a drummer who breathes, a lot for another beat. */
const BREATHE = 0.12, SWITCH = 3.2, ODD = 1.3, FIT = 2;
const SIMPLE = [2, 1 / 2, 3 / 2, 2 / 3, 4 / 3, 3 / 4];

/** The tempo along the song. One path through all looks, so a single passage that can be read in two ways does not turn it. */
export function tempoPath(f: Flux, beatsPerBar: number, tapped?: number): { at: number; bpm: number; weight: number }[] {
  const slowest = tapped ? Math.min(SLOWEST, tapped * 0.9) * Math.max(1, (tapped * 1.1) / FASTEST) : SLOWEST;
  const tempoOf = (state: number): number => slowest * Math.exp(state * STEP);
  const seen = looks(f, beatsPerBar, tempoOf, tapped);
  const cost = (l: Look, s: number): number => -FIT * l.weight * Math.log(Math.max(0.02, l.score[s]!));
  let total = Float64Array.from({ length: STATES }, (_, s) => cost(seen[0]!, s));
  const from: Int32Array[] = [];
  for (let i = 1; i < seen.length; i++) {
    const next = new Float64Array(STATES), back = new Int32Array(STATES);
    let cheapest = 0;
    for (let s = 1; s < STATES; s++) if (total[s]! < total[cheapest]!) cheapest = s;
    for (let s = 0; s < STATES; s++) {
      let best = Infinity, who = s;
      for (let d = -2; d <= 2; d++) { const p = s + d; if (p >= 0 && p < STATES && total[p]! + Math.abs(d) * BREATHE < best) { best = total[p]! + Math.abs(d) * BREATHE; who = p; } }
      const ratio = Math.exp((s - cheapest) * STEP);
      const jump = total[cheapest]! + SWITCH * (SIMPLE.some((r) => Math.abs(ratio / r - 1) < 0.012) ? ODD : 1);
      if (jump < best) { best = jump; who = cheapest; }
      next[s] = best + cost(seen[i]!, s); back[s] = who;
    }
    total = next; from.push(back);
  }
  let s = total.indexOf(Math.min(...total));
  const path: number[] = [s];
  for (let i = from.length - 1; i >= 0; i--) { s = from[i]![s]!; path.unshift(s); }
  return seen.map((l, i) => ({ at: l.at, bpm: l.weight > 0.05 && l.bpm[path[i]!]! > 0 ? l.bpm[path[i]!]! : tempoOf(path[i]!), weight: l.weight }));
}

/** A stretch with one kind of beat. `beats[i]` is the frame of its beat i. */
export interface Stretch { beats: Float64Array; /** 1 where music with a beat plays, down to 0 where nothing can be heard. */ heard: Float32Array; /** Share of its sound that begins on the beat, 1 is chance. */ hold: number; weight: number }

const PHASES = 64;
/** Beats that are read together, and how far apart the readings lie. */
const READ = 8, READ_HOP = 4;
/** Cost of a beat that slides by one of the 64 steps between two readings, of a cut in the song, and of a jump to the off-beat or a triplet, which is nearly always only an accent. */
const SLIDE = 1.2, CUT = 18, ACCENT = 3;

/** Where the beat lies along the song, given its tempo. Follows a drummer, and starts afresh after a cut. */
export function followBeat(f: Flux, path: { at: number; bpm: number; weight: number }[]): Stretch[] {
  // One clock for the whole song that runs at the tempo of each moment. A change of the kind of beat begins a new stretch.
  const edges: number[] = [0];
  for (let i = 1; i < path.length; i++) if (Math.abs(path[i]!.bpm / path[i - 1]!.bpm - 1) > 0.02) edges.push((path[i]!.at + path[i - 1]!.at) / 2);
  edges.push(f.data.length);
  const out: Stretch[] = [];
  for (let e = 1; e < edges.length; e++) {
    const from = edges[e - 1]!, to = edges[e]!;
    const inside = path.filter((p) => p.at >= from && p.at < to);
    const heard = inside.filter((p) => p.weight > 0.05);
    const steady = median((heard.length > 0 ? heard : inside).map((p) => p.bpm)) || path[0]!.bpm;
    // Small steps between readings are noise. Only a tempo that really moves is followed by the clock itself.
    const moves = heard.length > 3 && spread(heard.map((p) => p.bpm / steady)) > 0.006;
    const bpmAt = (frame: number): number => {
      if (!moves) return steady;
      let i = heard.findIndex((p) => p.at >= frame);
      if (i < 0) return heard[heard.length - 1]!.bpm;
      if (i === 0) return heard[0]!.bpm;
      const a = heard[i - 1]!, b = heard[i]!; i = (frame - a.at) / (b.at - a.at);
      return a.bpm + (b.bpm - a.bpm) * i;
    };
    const clock = [from];
    while (clock[clock.length - 1]! < to) clock.push(clock[clock.length - 1]! + (60 * f.rate) / bpmAt(clock[clock.length - 1]!));
    out.push(...phases(f.data, clock));
  }
  return out;
}

function median(values: number[]): number { const v = [...values].sort((a, b) => a - b); return v[v.length >> 1] ?? 0; }
/** Width of the middle 80 percent. */
function spread(values: number[]): number { const v = [...values].sort((a, b) => a - b); return v[Math.floor(v.length * 0.9)]! - v[Math.floor(v.length * 0.1)]!; }

function phases(data: Float32Array, clock: number[]): Stretch[] {
  const reads = Math.max(1, Math.floor((clock.length - 1 - READ) / READ_HOP) + 1);
  // For each reading, how much begins at each of the 64 places of a beat.
  const heights: Float64Array[] = [], loud: number[] = [];
  for (let r = 0; r < reads; r++) {
    const sums = new Float64Array(PHASES);
    let n = 0, all = 0;
    for (let b = r * READ_HOP; b < Math.min(clock.length - 1, r * READ_HOP + READ); b++, n++) {
      const start = clock[b]!, step = (clock[b + 1]! - start) / PHASES;
      for (let p = 0; p < PHASES; p++) { const v = at(data, start + p * step); sums[p]! += v; all += v; }
    }
    const mean = all / PHASES;
    loud.push(mean / Math.max(1, n));
    heights.push(sums.map((_, p) => (mean > 0 ? (sums[mod(p - 1, PHASES)]! + 2 * sums[p]! + sums[mod(p + 1, PHASES)]!) / 4 / mean : 1)));
  }
  const usual = [...loud].sort((a, b) => a - b)[Math.floor(loud.length * 0.6)] || 1;
  const gain = (r: number, p: number): number => Math.min(1, loud[r]! / usual) * Math.min(heights[r]![p]!, 8);
  let total = Float64Array.from({ length: PHASES }, (_, p) => gain(0, p));
  const from: Int16Array[] = [];
  for (let r = 1; r < reads; r++) {
    const next = new Float64Array(PHASES), back = new Int16Array(PHASES);
    for (let p = 0; p < PHASES; p++) {
      let best = -Infinity, who = p;
      for (let q = 0; q < PHASES; q++) {
        const d = Math.abs(mod(p - q + PHASES / 2, PHASES) - PHASES / 2);
        const accent = [1 / 2, 1 / 3, 1 / 4].some((x) => Math.abs(d / PHASES - x) < 0.02);
        const v = total[q]! - (d <= 2 ? d * d * SLIDE : accent ? CUT * ACCENT : CUT);
        if (v > best) { best = v; who = q; }
      }
      next[p] = best + gain(r, p); back[p] = who;
    }
    total = next; from.push(back);
  }
  let p = total.indexOf(Math.max(...total));
  const path: number[] = [p];
  for (let i = from.length - 1; i >= 0; i--) { p = from[i]![p]!; path.unshift(p); }

  // Whole beats of the clock plus the place in the beat, stretch by stretch.
  const out: Stretch[] = [];
  for (let first = 0; first < reads;) {
    let last = first;
    while (last + 1 < reads && Math.abs(mod(path[last + 1]! - path[last]! + PHASES / 2, PHASES) - PHASES / 2) <= 2) last++;
    const places: { b: number; phase: number }[] = [];
    let turn = 0;
    for (let r = first; r <= last; r++) {
      if (r > first) { const d = path[r]! - path[r - 1]!; if (d > PHASES / 2) turn--; else if (d < -PHASES / 2) turn++; }
      // Finer than one step: the middle of the peak.
      const h = heights[r]!, q = path[r]!, [a, m, c] = [h[mod(q - 1, PHASES)]!, h[q]!, h[mod(q + 1, PHASES)]!];
      const bend = a - 2 * m + c;
      places.push({ b: r * READ_HOP + (READ - 1) / 2, phase: (q + (bend < 0 ? clamp((0.5 * (a - c)) / bend, -1, 1) : 0)) / PHASES + turn });
    }
    // A stretch ends halfway between the last reading before the cut and the first one after it.
    const begin = first === 0 ? 0 : first * READ_HOP + READ / 2 - READ_HOP / 2;
    const end = last === reads - 1 ? clock.length - 2 : last * READ_HOP + READ / 2 + READ_HOP / 2;
    const beats: number[] = [], heard: number[] = [];
    for (let b = Math.floor(begin) - 1; b <= end + 1; b++) {
      let i = places.findIndex((x) => x.b >= b);
      if (i < 0) i = places.length;
      const x = places[Math.max(0, i - 1)]!, y = places[Math.min(places.length - 1, i)]!;
      const phase = x === y ? x.phase : x.phase + ((y.phase - x.phase) * (b - x.b)) / (y.b - x.b);
      const place = clamp(b + phase, 0, clock.length - 1.001), k = Math.floor(place);
      const frame = clock[k]! + (clock[k + 1]! - clock[k]!) * (place - k);
      if (b + phase >= begin && b + phase <= end + 0.5 && frame > (beats[beats.length - 1] ?? -1) + 1) {
        beats.push(frame);
        const r = clamp(Math.round((b - (READ - 1) / 2) / READ_HOP), first, last);
        heard.push(Math.min(1, loud[r]! / usual) * Math.min(1, Math.max(0, heights[r]![path[r]!]! - 1.5) / 2));
      }
    }
    let hold = 0, weight = 0;
    for (let r = first; r <= last; r++) { const w = Math.min(1, loud[r]! / usual); hold += w * heights[r]![path[r]!]!; weight += w; }
    out.push({ beats: Float64Array.from(beats), heard: Float32Array.from(heard), hold: hold / Math.max(1e-9, weight), weight });
    first = last + 1;
  }
  return out;
}
