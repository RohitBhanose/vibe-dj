import { Biquad } from '@/pack/dsp';

export const HOP = 128;

export interface Onsets {
  /** Frames per second. */
  rate: number;
  /** Strength of a new sound per frame, low band weighted, with the running mean removed. */
  strength: Float32Array;
  /** The low part alone. */
  low: Float32Array;
  /** Energy per frame, below 150 Hz and everything. */
  lowEnergy: Float32Array;
  allEnergy: Float32Array;
}

/** Step 1 of the recipe: rise over 3 frames of log energy below 150 Hz, plus 0.6 of the same above it. */
export function onsets(mono: Float32Array, sampleRate: number): Onsets {
  const frames = Math.floor(mono.length / HOP);
  const lowEnergy = new Float32Array(frames);
  const highEnergy = new Float32Array(frames);
  const allEnergy = new Float32Array(frames);
  const f1 = new Biquad('low', 150 * (44100 / sampleRate));
  const f2 = new Biquad('low', 150 * (44100 / sampleRate));
  for (let k = 0; k < frames; k++) {
    let low = 0, high = 0, all = 0;
    for (let i = k * HOP; i < (k + 1) * HOP; i++) {
      const x = mono[i]!;
      const l = f2.step(f1.step(x));
      const h = x - l;
      low += l * l; high += h * h; all += x * x;
    }
    lowEnergy[k] = low / HOP; highEnergy[k] = high / HOP; allEnergy[k] = all / HOP;
  }
  const rise = (energy: Float32Array): Float32Array => {
    // A block of 3 ms is shorter than a bass wave, so smooth a little before taking the logarithm.
    const logs = new Float32Array(frames);
    let smooth = 0;
    for (let k = 0; k < frames; k++) { smooth += (energy[k]! - smooth) * 0.35; logs[k] = Math.log(smooth + 1e-6); }
    const out = new Float32Array(frames);
    for (let k = 3; k < frames; k++) out[k] = Math.max(0, logs[k]! - logs[k - 3]!);
    return out;
  };
  const rate = sampleRate / HOP;
  const lowRise = rise(lowEnergy);
  const highRise = rise(highEnergy);
  const sum = new Float32Array(frames);
  for (let k = 0; k < frames; k++) sum[k] = lowRise[k]! + 0.6 * highRise[k]!;
  return { rate, strength: overMean(sum, rate), low: overMean(lowRise, rate), lowEnergy, allEnergy };
}

function overMean(data: Float32Array, rate: number): Float32Array {
  const half = Math.round((0.75 * rate) / 2);
  const out = new Float32Array(data.length);
  let sum = 0;
  for (let i = 0; i < Math.min(half, data.length); i++) sum += data[i]!;
  for (let i = 0; i < data.length; i++) {
    if (i + half < data.length) sum += data[i + half]!;
    if (i - half - 1 >= 0) sum -= data[i - half - 1]!;
    out[i] = Math.max(0, data[i]! - sum / (2 * half + 1));
  }
  return out;
}
