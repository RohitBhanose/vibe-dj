import { mod, simpleGrid } from '@/shared/music';
import type { BeatsPerBar, Grid } from '@/shared/types';
import { onsets, type Onsets } from './onset';

const LOW_BPM = 70;
const HIGH_BPM = 180;
const DRIFT_MS = 45;
/** Filters and smoothing report a hit this much after it starts. Measured on the practice tracks. */
const ONSET_LAG = 0.0042;
/** Width in octaves of the preference for tempos near 122. Narrower, and slow hip-hop reads as 4/3 too fast. */
const TEMPO_WIDTH = 0.95;
/** A section only counts as moved when its own beat fits clearly better than the beat of the grid. */
const CLEARLY_BETTER = 1.2;

const at = (data: Float32Array, position: number): number => {
  const i = Math.floor(position);
  const f = position - i;
  return i < 0 || i + 1 >= data.length ? 0 : data[i]! * (1 - f) + data[i + 1]! * f;
};

/** Step 2: autocorrelation at 1, 2 and 4 beats (or the bar, where it is not 4), weighted towards the tempo of dance music. */
function coarse(o: Onsets, beatsPerBar: number): number {
  const spans = { 3: [1, 3, 6], 4: [1, 2, 4], 6: [1, 3, 6], 7: [1, 7, 7] }[beatsPerBar] ?? [1, 2, 4];
  const maxLag = Math.ceil((Math.max(...spans) * 60 * o.rate) / LOW_BPM) + 2;
  const cor = new Float32Array(maxLag);
  for (let lag = Math.floor((60 * o.rate) / HIGH_BPM) - 2; lag < maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < o.strength.length; i += 2) sum += o.strength[i]! * o.strength[i + lag]!;
    cor[lag] = sum / Math.max(1, o.strength.length - lag);
  }
  let best = 0, bestBpm = 120;
  for (let bpm = LOW_BPM; bpm <= HIGH_BPM; bpm += 0.25) {
    const lag = (60 * o.rate) / bpm;
    let score = 0;
    for (const beats of spans) {
      let top = 0;
      for (let d = -1.5; d <= 1.5; d += 0.5) top = Math.max(top, at(cor, lag * beats + d));
      score += top;
    }
    score *= Math.exp(-0.5 * (Math.log2(bpm / 122) / TEMPO_WIDTH) ** 2);
    if (score > best) { best = score; bestBpm = bpm; }
  }
  return bestBpm;
}

interface Phase { score: number; offset: number }

/** Lay beats of one length over a stretch of the envelope and find where they fit best. Offsets in frames. */
function bestPhase(data: Float32Array, beat: number, from = 0, to = data.length): Phase {
  const bins = Math.max(16, Math.round(beat));
  const sums = new Float32Array(bins);
  let n = 0;
  for (let start = from; start + beat <= to; start += beat) {
    for (let b = 0; b < bins; b++) sums[b]! += at(data, start + (b * beat) / bins);
    n++;
  }
  let best = 0;
  const smooth = (b: number): number => sums[mod(b - 1, bins)]! * 0.5 + sums[mod(b, bins)]! + sums[mod(b + 1, bins)]! * 0.5;
  for (let b = 1; b < bins; b++) if (smooth(b) > smooth(best)) best = b;
  const [a, m, c] = [smooth(best - 1), smooth(best), smooth(best + 1)];
  const shift = a - 2 * m + c === 0 ? 0 : (0.5 * (a - c)) / (a - 2 * m + c);
  return { score: m / Math.max(1, n), offset: from + ((best + shift) * beat) / bins };
}

/** Step 3: slide a grid in steps of 0.02 BPM and keep the strongest. Whole numbers win when they are nearly as good. */
function fine(o: Onsets, around: number): { bpm: number; phase: Phase } {
  const score = (bpm: number): Phase => bestPhase(o.strength, (60 * o.rate) / bpm);
  let bpm = around;
  let phase = score(around);
  for (let k = -60; k <= 60; k++) {
    const candidate = around + k * 0.02;
    const p = score(candidate);
    if (p.score > phase.score) { bpm = candidate; phase = p; }
  }
  const whole = Math.round(bpm);
  if (Math.abs(whole - bpm) <= 0.07) {
    const p = score(whole);
    if (p.score >= phase.score * 0.93) return { bpm: whole, phase: p };
  }
  return { bpm, phase };
}

/**
 * Off-beat hats and pushed kicks can look as strong as the beat itself, above all in hip-hop. What gives the beat
 * away is the backbeat: on the beat, kick and snare take turns, and halfway between two beats nothing does.
 * Returns how much the point at `start` behaves like the beat.
 */
export function beatEvidence(o: Onsets, beat: number, start: number): number {
  const { low, high, all } = rises(o);
  const top = (data: Float32Array, t: number): number => {
    let best = 0;
    for (let k = -4; k <= 4; k++) best = Math.max(best, data[Math.round(t) + k] ?? 0);
    return best;
  };
  const lows = [0, 0], highs = [0, 0];
  let total = 0, n = 0;
  for (let t = start; t < all.length; t += beat, n++) {
    total += top(all, t);
    lows[n % 2]! += top(low, t);
    highs[n % 2]! += top(high, t);
  }
  return (total + 2 * Math.abs(highs[0]! - highs[1]!) + 2 * Math.abs(lows[0]! - lows[1]!)) / Math.max(1, n);
}

/** Both cues together: how strong the hits are, and whether they behave like a beat. Neither is enough alone. */
export function beatScore(o: Onsets, beat: number, start: number): number {
  let sum = 0;
  for (let t = start; t < o.strength.length; t += beat) sum += Math.max(at(o.strength, t - 1), at(o.strength, t), at(o.strength, t + 1));
  return beatEvidence(o, beat, start) * Math.sqrt(sum);
}

const riseCache = new WeakMap<Onsets, { low: Float32Array; high: Float32Array; all: Float32Array }>();
/** Rise of the level itself, not of its logarithm, in each band. */
function rises(o: Onsets): { low: Float32Array; high: Float32Array; all: Float32Array } {
  let found = riseCache.get(o);
  if (!found) {
    const rise = (energy: (k: number) => number): Float32Array => {
      const level = new Float32Array(o.allEnergy.length);
      let smooth = 0;
      for (let k = 0; k < level.length; k++) { smooth += (energy(k) - smooth) * 0.35; level[k] = Math.sqrt(smooth); }
      return level.map((v, k) => (k < 3 ? 0 : Math.max(0, v - level[k - 3]!)));
    };
    found = {
      low: rise((k) => o.lowEnergy[k]!),
      high: rise((k) => Math.max(0, o.allEnergy[k]! - o.lowEnergy[k]!)),
      all: rise((k) => o.allEnergy[k]!),
    };
    riseCache.set(o, found);
  }
  return found;
}

function settleHalfBeat(o: Onsets, beat: number, offset: number): number {
  const other = bestPhaseNear(o.strength, beat, offset + beat / 2);
  return beatScore(o, beat, other) > beatScore(o, beat, offset) ? mod(other, beat) : offset;
}

/** Refine a beat position within a few frames. */
function bestPhaseNear(data: Float32Array, beat: number, offset: number): number {
  const sum = (d: number): number => { let s = 0; for (let t = offset + d; t < data.length; t += beat) s += at(data, t); return s; };
  const smooth = (d: number): number => sum(d - 1) * 0.5 + sum(d) + sum(d + 1) * 0.5;
  let best = 0;
  for (let d = -5; d <= 5; d++) if (smooth(d) > smooth(best)) best = d;
  const [a, m, c] = [smooth(best - 1), smooth(best), smooth(best + 1)];
  return offset + best + (a - 2 * m + c === 0 ? 0 : (0.5 * (a - c)) / (a - 2 * m + c));
}

/** Step 4: phrases begin on a bar line, so the beat where the energy changes most tells where the bars start. */
function barStart(o: Onsets, beat: number, offset: number, beatsPerBar: number): number {
  const beats = Math.floor((o.allEnergy.length - offset) / beat);
  const level = (data: Float32Array, b: number): number => {
    let sum = 0;
    const from = Math.max(0, Math.round(offset + b * beat));
    const to = Math.min(data.length, Math.round(offset + (b + 1) * beat));
    for (let i = from; i < to; i++) sum += data[i]!;
    return sum / Math.max(1, to - from);
  };
  const low = Array.from({ length: beats }, (_, b) => level(o.lowEnergy, b));
  const all = Array.from({ length: beats }, (_, b) => level(o.allEnergy, b));
  const mean = (data: number[], from: number, to: number): number => {
    let sum = 0, n = 0;
    for (let i = Math.max(0, from); i < Math.min(data.length, to); i++) { sum += data[i]!; n++; }
    return n ? sum / n : 0;
  };
  const lowMean = mean(low, 0, beats) || 1;
  const allMean = mean(all, 0, beats) || 1;
  // Whole bars, at least 8 beats, so that the pattern inside a bar cancels out.
  const span = beatsPerBar * Math.ceil(8 / beatsPerBar);
  const change = low.map((_, b) => (b < span || b > beats - span ? 0
    : Math.abs(mean(low, b, b + span) - mean(low, b - span, b)) / lowMean + Math.abs(mean(all, b, b + span) - mean(all, b - span, b)) / allMean));
  const limit = [...change].sort((a, b) => a - b)[Math.floor(change.length * 0.975)] ?? 0;
  const votes = new Array<number>(beatsPerBar).fill(0);
  change.forEach((c, b) => {
    if (c < limit || c === 0 || c < (change[b - 1] ?? 0) || c < (change[b + 1] ?? 0)) return;
    // Next to a silent beat two neighbours tie. Let both have the vote, and the low hits below decide.
    for (const n of [b - 1, b, b + 1]) if ((change[n] ?? 0) >= c * 0.97) votes[mod(n, beatsPerBar)]! += c;
  });
  // A small extra vote for the strongest low hit of the bar.
  const hits = new Array<number>(beatsPerBar).fill(0);
  for (let b = 0; b < beats; b++) {
    let top = 0;
    for (let d = -3; d <= 3; d++) top = Math.max(top, at(o.low, offset + b * beat + d));
    hits[mod(b, beatsPerBar)]! += top;
  }
  const total = votes.reduce((a, b) => a + b, 0) || 1;
  const topHit = Math.max(...hits) || 1;
  const score = votes.map((v, i) => v / total + 0.15 * (hits[i]! / topHit));
  return score.indexOf(Math.max(...score));
}

export interface SectionFit { ms: number; /** How much better the section's own beat fits than the beat of the grid. */ better: number; }

/** The beat of each part of the track compared with the grid. */
export function sectionFits(o: Onsets, beat: number, offset: number, parts: number): SectionFit[] {
  const size = o.strength.length / parts;
  return Array.from({ length: parts }, (_, k) => {
    const from = Math.round(k * size);
    const to = Math.round(from + size);
    const p = bestPhase(o.strength, beat, from, to);
    const error = mod(p.offset - offset + beat / 2, beat) - beat / 2;
    let onGrid = 0, n = 0;
    for (let t = offset + Math.ceil((from - offset) / beat) * beat; t < to; t += beat, n++) {
      onGrid += at(o.strength, t - 1) * 0.5 + at(o.strength, t) + at(o.strength, t + 1) * 0.5;
    }
    return { ms: (error / o.rate) * 1000, better: p.score / Math.max(1e-9, onGrid / Math.max(1, n)) };
  });
}

/**
 * A steady song can lean on the off-beat or on a swung note in some sections, but always on the same one.
 * A tempo that moves puts the beat of its sections in different places. So look for enough sections that
 * disagree with the grid and also with each other.
 */
function wanders(o: Onsets, beat: number, offset: number, parts: number, enough: number): boolean {
  const beatMs = (beat / o.rate) * 1000;
  const moved = sectionFits(o, beat, offset, parts)
    .filter((s) => Math.abs(s.ms) > DRIFT_MS && s.better > CLEARLY_BETTER && Math.abs(s.ms) < beatMs * 0.46)
    .map((s) => s.ms / beatMs);
  return moved.length >= enough && Math.max(...moved) - Math.min(...moved) > 0.05;
}

export interface TempoResult { grid: Grid; drifts: boolean }

export function findTempo(mono: Float32Array, sampleRate: number, beatsPerBar: BeatsPerBar = 4): TempoResult {
  const o = onsets(mono, sampleRate);
  if (!o.strength.some((v) => v > 0)) return { grid: simpleGrid(120, 0, beatsPerBar), drifts: false };
  const { bpm, phase } = fine(o, coarse(o, beatsPerBar));
  const beat = (60 * o.rate) / bpm;
  const offset = settleHalfBeat(o, beat, mod(phase.offset, beat));
  const start = barStart(o, beat, offset, beatsPerBar);
  let first = (offset + start * beat) / o.rate - ONSET_LAG;
  const bar = (beatsPerBar * 60) / bpm;
  while (first - bar >= -0.02) first -= bar;
  // Sixths of a song first. A tempo that swings blurs those, so look at shorter parts as well.
  const drifts = wanders(o, beat, offset, 6, 2) || wanders(o, beat, offset, 16, 4);
  return { grid: simpleGrid(bpm, first, beatsPerBar), drifts };
}
