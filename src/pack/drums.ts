import { Biquad, drive, filter, normalize, Random, seconds, shape, SR } from './dsp';

/** A tone whose pitch falls from `from` to `to`, the heart of every drum here. */
function thump(length: number, from: number, to: number, fall: number, decay: number): Float32Array {
  const out = seconds(length);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    phase += (to + (from - to) * Math.exp(-t / fall)) / SR;
    out[i] = Math.sin(2 * Math.PI * phase) * Math.exp(-t / decay);
  }
  return out;
}

function noise(length: number, random: Random): Float32Array {
  const out = seconds(length);
  for (let i = 0; i < out.length; i++) out[i] = random.both();
  return out;
}

function mix(...layers: [Float32Array, number][]): Float32Array {
  const out = new Float32Array(Math.max(...layers.map(([d]) => d.length)));
  for (const [data, gain] of layers) for (let i = 0; i < data.length; i++) out[i]! += data[i]! * gain;
  return out;
}

const fadeEnd = (data: Float32Array): Float32Array => {
  const n = Math.min(data.length, Math.round(0.012 * SR));
  for (let i = 0; i < n; i++) data[data.length - 1 - i]! *= i / n;
  return data;
};

/** Several struck modes, for skins and small metal. */
function modes(length: number, list: [frequency: number, decay: number, gain: number][], random: Random): Float32Array {
  const out = seconds(length);
  for (const [f, decay, gain] of list) {
    const phase = random.next() * 0.3;
    for (let i = 0; i < out.length; i++) out[i]! += gain * Math.sin(2 * Math.PI * ((f * i) / SR + phase)) * Math.exp(-i / (decay * SR));
  }
  return out;
}

export type Drum =
  | 'kick' | 'softkick' | 'housekick' | 'snare' | 'clap' | 'rim' | 'hat' | 'openhat' | 'shaker' | 'crash' | 'tom'
  | 'dholbass' | 'dholtreble' | 'tasha' | 'lezim' | 'ge' | 'na' | 'tin' | 'manjeera' | 'ghungroo';

const recipes: Record<Drum, (random: Random, variant: number) => Float32Array> = {
  kick: (r) => drive(mix([thump(0.42, 150, 47, 0.028, 0.13), 1], [shape(filter(noise(0.02, r), 'high', 1800), 0, 0.003), 0.28]), 1.6),
  softkick: (r) => drive(mix([thump(0.5, 118, 44, 0.04, 0.17), 1], [shape(filter(noise(0.02, r), 'low', 2500), 0, 0.004), 0.2]), 1.2),
  housekick: (r) => drive(mix([thump(0.36, 190, 50, 0.022, 0.115), 1], [shape(filter(noise(0.015, r), 'high', 2500), 0, 0.002), 0.3]), 2),
  snare: (r, v) => mix(
    [thump(0.2, 260 + v * 6, 185, 0.02, 0.05), 0.75],
    [shape(filter(filter(noise(0.26, r), 'high', 900), 'peak', 3200, 0.8, 5), 0.0005, 0.062), 0.62],
  ),
  clap: (r) => {
    const out = seconds(0.3);
    const body = filter(filter(noise(0.3, r), 'band', 1500, 0.9), 'high', 600);
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      let e = Math.exp(-Math.max(0, t - 0.024) / 0.065) * (t >= 0.024 ? 1 : 0);
      for (const start of [0, 0.009, 0.017]) if (t >= start && t < start + 0.009) e = Math.max(e, 0.75 * Math.exp(-(t - start) / 0.0035));
      out[i] = body[i]! * e;
    }
    return out;
  },
  rim: (r) => mix([modes(0.09, [[1720, 0.012, 1], [2650, 0.008, 0.6], [480, 0.014, 0.5]], r), 1], [shape(filter(noise(0.02, r), 'high', 3000), 0, 0.002), 0.4]),
  hat: (r, v) => shape(filter(filter(noise(0.09, r), 'high', 7200 + v * 250), 'peak', 9800, 1.4, 5), 0.0004, 0.016 + v * 0.0016),
  openhat: (r) => shape(filter(filter(noise(0.34, r), 'high', 6800), 'peak', 9200, 1.2, 5), 0.0006, 0.1),
  shaker: (r, v) => {
    const out = filter(filter(noise(0.1, r), 'band', 6200 + v * 300, 0.8), 'high', 3500);
    for (let i = 0; i < out.length; i++) { const t = i / SR; out[i]! *= Math.min(1, t / 0.014) * Math.exp(-Math.max(0, t - 0.014) / 0.02); }
    return out;
  },
  crash: (r) => {
    const metal = modes(2.4, [[3120, 0.5, 0.2], [4310, 0.45, 0.2], [5570, 0.4, 0.15], [7030, 0.32, 0.12]], r);
    return mix([shape(filter(noise(2.4, r), 'high', 3800), 0.001, 0.52), 0.8], [metal, 0.35]);
  },
  tom: (r, v) => mix([thump(0.42, 190 - v * 22, 116 - v * 14, 0.04, 0.12), 1], [shape(noise(0.03, r), 0, 0.005), 0.15]),
  // Dhol: the thick stick on the bass skin bends in pitch, the thin one cracks on the treble skin.
  dholbass: (r) => drive(mix([thump(0.5, 128, 66, 0.055, 0.16), 1], [thump(0.2, 235, 170, 0.03, 0.05), 0.35], [shape(filter(noise(0.03, r), 'low', 1800), 0, 0.006), 0.35]), 1.5),
  dholtreble: (r, v) => mix(
    [modes(0.14, [[395 + v * 9, 0.03, 0.8], [815 + v * 12, 0.021, 0.6], [1310, 0.014, 0.35], [2240, 0.008, 0.25]], r), 1],
    [shape(filter(noise(0.04, r), 'high', 2600), 0, 0.006), 0.55],
  ),
  tasha: (r, v) => mix(
    [modes(0.11, [[610 + v * 14, 0.018, 0.6], [1190 + v * 22, 0.014, 0.6], [2060, 0.01, 0.5]], r), 1],
    [shape(filter(filter(noise(0.08, r), 'high', 2300), 'peak', 4300, 1, 6), 0, 0.017), 0.8],
  ),
  // Lezim: small jingling discs, so many short high partials that do not quite agree.
  lezim: (r, v) => {
    const partials = Array.from({ length: 11 }, (): [number, number, number] => [r.range(3600, 9800), r.range(0.018, 0.06), r.range(0.3, 1)]);
    return mix([modes(0.22, partials, r), 0.25], [shape(filter(noise(0.1, r), 'high', 5200 + v * 200), 0.001, 0.02), 0.5]);
  },
  // Tabla strokes.
  ge: () => {
    const out = seconds(0.55);
    let phase = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      phase += (78 + 26 * Math.exp(-t / 0.018) + 16 * Math.sin(Math.min(Math.PI, t * 9)) * Math.exp(-t / 0.25)) / SR;
      out[i] = Math.sin(2 * Math.PI * phase) * Math.exp(-t / 0.17);
    }
    return drive(out, 1.3);
  },
  na: (r) => mix([modes(0.3, [[588, 0.05, 0.7], [882, 0.075, 0.9], [1176, 0.05, 0.45], [1764, 0.02, 0.25]], r), 1], [shape(filter(noise(0.015, r), 'high', 2500), 0, 0.002), 0.4]),
  tin: (r) => mix([modes(0.42, [[294, 0.09, 0.9], [588, 0.12, 0.8], [882, 0.05, 0.25]], r), 1], [shape(filter(noise(0.01, r), 'high', 2000), 0, 0.002), 0.2]),
  manjeera: (r) => modes(0.9, [[2790, 0.24, 1], [2812, 0.22, 0.8], [5630, 0.12, 0.45], [8120, 0.06, 0.25]], r),
  ghungroo: (r) => {
    const out = seconds(0.36);
    for (let hit = 0; hit < 9; hit++) {
      const start = Math.round(r.range(0, 0.07) * SR);
      const f = r.range(3900, 7600);
      const gain = r.range(0.3, 1);
      for (let i = start; i < out.length; i++) out[i]! += gain * Math.sin((2 * Math.PI * f * (i - start)) / SR) * Math.exp(-(i - start) / (0.03 * SR));
    }
    return out;
  },
};

export const DRUMS = Object.keys(recipes) as Drum[];

/** Four slightly different takes of every drum, so that repeated hits do not sound like a machine gun. */
export class DrumKit {
  private readonly takes = new Map<string, Float32Array>();
  constructor(private readonly seed: number) {}
  get(drum: Drum, variant: number): Float32Array {
    const key = `${drum}:${variant % 4}`;
    let data = this.takes.get(key);
    if (!data) {
      const random = new Random(this.seed + (variant % 4) * 977 + drum.length * 131 + drum.charCodeAt(0));
      data = fadeEnd(normalize(recipes[drum](random, variant % 4)));
      this.takes.set(key, data);
    }
    return data;
  }
}

/** Rising noise that leads into a drop. */
export function riser(length: number, random: Random): Float32Array {
  const out = noise(length, random);
  const f = new Biquad('band', 400, 1.6);
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length;
    if (i % 32 === 0) f.set('band', 380 * 18 ** t, 1.6);
    out[i] = f.step(out[i]!) * t * t * Math.min(1, (out.length - i) / 300);
  }
  return normalize(out);
}
