import { clamp } from '@/shared/music';
import type { AudioPart } from '@/shared/types';
import { Fft } from './fft';

const SIZE = 4096;
const HOP = 1024;
const TIME_SPAN = 8;
const BAND_SPAN = 8;

/** Median of a small window, by insertion into a fixed buffer. */
function median(values: Float32Array, n: number): number {
  for (let i = 1; i < n; i++) {
    const v = values[i]!;
    let k = i - 1;
    while (k >= 0 && values[k]! > v) { values[k + 1] = values[k]!; k--; }
    values[k + 1] = v;
  }
  return values[n >> 1]!;
}

/**
 * A quick approximate split for machines without the real separator. Hits spread over many frequencies for a short
 * time, notes stay on one frequency for a long time, and lead vocals sit in the middle of the stereo picture.
 * The melody part is whatever is left, so the four parts always add up to the original.
 */
export function roughSplit(left: Float32Array, right: Float32Array, sampleRate: number, onProgress: (p: number) => void = () => undefined): AudioPart[] {
  const length = left.length;
  const bins = SIZE / 2 + 1;
  const frames = Math.floor((length + SIZE) / HOP) + 1;
  const mid = new Float32Array(length + SIZE * 2);
  const side = new Float32Array(length + SIZE * 2);
  for (let i = 0; i < length; i++) { mid[i + SIZE] = (left[i]! + right[i]!) / 2; side[i + SIZE] = (left[i]! - right[i]!) / 2; }

  const vocal = new Float32Array(mid.length);
  const drums = new Float32Array(mid.length);
  const bass = new Float32Array(mid.length);
  const fft = new Fft(SIZE);
  const sideFft = new Fft(SIZE);
  const back = new Fft(SIZE);
  // Magnitudes of the frames around the current one, in a ring.
  const ring = Array.from({ length: TIME_SPAN * 2 + 1 }, () => new Float32Array(bins));
  const spectra = Array.from({ length: TIME_SPAN * 2 + 1 }, () => ({ re: new Float32Array(bins), im: new Float32Array(bins), side: new Float32Array(bins) }));
  const sorter = new Float32Array(Math.max(TIME_SPAN, BAND_SPAN) * 2 + 1);
  const hz = sampleRate / SIZE;
  const window = fft.window;

  const load = (frame: number): void => {
    const slot = frame % ring.length;
    const start = frame * HOP;
    fft.forward(mid, start);
    sideFft.forward(side, start);
    const target = spectra[slot]!;
    for (let k = 0; k < bins; k++) {
      target.re[k] = fft.re[k]!; target.im[k] = fft.im[k]!;
      target.side[k] = Math.hypot(sideFft.re[k]!, sideFft.im[k]!);
      ring[slot]![k] = Math.hypot(fft.re[k]!, fft.im[k]!);
    }
  };
  const put = (out: Float32Array, frame: number, source: { re: Float32Array; im: Float32Array }, mask: Float32Array): void => {
    back.re.fill(0); back.im.fill(0);
    for (let k = 0; k < bins; k++) {
      const re = source.re[k]! * mask[k]!, im = source.im[k]! * mask[k]!;
      back.re[k] = re; back.im[k] = im;
      if (k > 0 && k < SIZE / 2) { back.re[SIZE - k] = re; back.im[SIZE - k] = -im; }
    }
    back.inverse();
    const start = frame * HOP;
    // Two Hann windows at a quarter hop add up to 1.5.
    for (let i = 0; i < SIZE && start + i < out.length; i++) out[start + i]! += (back.re[i]! * window[i]!) / 1.5;
  };

  const masks = { vocal: new Float32Array(bins), drums: new Float32Array(bins), bass: new Float32Array(bins) };
  for (let f = 0; f < Math.min(TIME_SPAN, frames); f++) load(f);
  for (let frame = 0; frame < frames; frame++) {
    if (frame + TIME_SPAN < frames) load(frame + TIME_SPAN);
    const slot = frame % ring.length;
    const now = ring[slot]!;
    const { side: sides } = spectra[slot]!;
    for (let k = 0; k < bins; k++) {
      let n = 0;
      for (let d = -TIME_SPAN; d <= TIME_SPAN; d++) { const f = frame + d; if (f >= 0 && f < frames) sorter[n++] = ring[f % ring.length]![k]!; }
      const steady = median(sorter, n);
      n = 0;
      for (let d = -BAND_SPAN; d <= BAND_SPAN; d++) { const b = k + d; if (b >= 0 && b < bins) sorter[n++] = now[b]!; }
      const sudden = median(sorter, n);
      const f = k * hz;
      // A kick is as narrow in pitch as a bass note. What gives it away is that it is gone again a moment later.
      const burst = f < 240 ? clamp((now[k]! / (steady + 1e-9) - 1.6) / 1.6, 0, 1) : 0;
      const hit = Math.max((sudden * sudden) / (sudden * sudden + steady * steady + 1e-12), burst);
      const centre = now[k]! / (now[k]! + 1.6 * sides[k]! + 1e-9);
      const low = f < 130 ? 1 : f < 220 ? (220 - f) / 90 : 0;
      const voiceRange = f < 160 ? 0 : f < 260 ? (f - 160) / 100 : f < 7500 ? 1 : f < 10000 ? (10000 - f) / 2500 : 0;
      masks.drums[k] = hit;
      masks.bass[k] = (1 - hit) * low;
      masks.vocal[k] = (1 - hit) * (1 - low) * voiceRange * Math.max(0, centre * 1.6 - 0.75);
    }
    for (const [name, out] of [['vocal', vocal], ['drums', drums], ['bass', bass]] as const) put(out, frame, spectra[slot]!, masks[name]);
    if (frame % 200 === 0) onProgress(frame / frames);
  }

  const clip = (v: number): number => Math.max(-32767, Math.min(32767, Math.round(v * 32767)));
  const parts = { vocal: new Int16Array(length), drums: new Int16Array(length), bass: new Int16Array(length) };
  const melody = [new Int16Array(length), new Int16Array(length)] as const;
  for (let i = 0; i < length; i++) {
    const v = clip(vocal[i + SIZE]!), d = clip(drums[i + SIZE]!), b = clip(bass[i + SIZE]!);
    parts.vocal[i] = v; parts.drums[i] = d; parts.bass[i] = b;
    melody[0][i] = Math.max(-32767, Math.min(32767, clip(left[i]!) - v - d - b));
    melody[1][i] = Math.max(-32767, Math.min(32767, clip(right[i]!) - v - d - b));
  }
  return [
    { stem: 'vocal', channels: [parts.vocal] }, { stem: 'drums', channels: [parts.drums] },
    { stem: 'bass', channels: [parts.bass] }, { stem: 'melody', channels: [...melody] },
  ];
}
