import { Biquad } from '@/pack/dsp';
import type { Waveform } from '@/shared/types';

const STEP = 128;

/** Peak of the low, mid and high band for every 128 samples, on a curve that keeps quiet parts visible. */
export function waveform(mono: Float32Array, sampleRate: number): Waveform {
  const steps = Math.ceil(mono.length / STEP);
  const bands = new Uint8Array(steps * 3);
  const scale = 44100 / sampleRate;
  const low = [new Biquad('low', 200 * scale), new Biquad('low', 200 * scale)];
  const high = [new Biquad('high', 2800 * scale), new Biquad('high', 2800 * scale)];
  for (let s = 0; s < steps; s++) {
    let a = 0, b = 0, c = 0;
    const end = Math.min(mono.length, (s + 1) * STEP);
    for (let i = s * STEP; i < end; i++) {
      const x = mono[i]!;
      const l = low[1]!.step(low[0]!.step(x));
      const h = high[1]!.step(high[0]!.step(x));
      a = Math.max(a, Math.abs(l)); b = Math.max(b, Math.abs(x - l - h)); c = Math.max(c, Math.abs(h));
    }
    bands[s * 3] = Math.min(255, 255 * Math.sqrt(a));
    bands[s * 3 + 1] = Math.min(255, 255 * Math.sqrt(b));
    bands[s * 3 + 2] = Math.min(255, 255 * Math.sqrt(c * 1.6));
  }
  return { step: STEP, sampleRate, bands };
}
