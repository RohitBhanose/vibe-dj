import { Biquad, drive, hz, normalize, Random, Saw, seconds, SR } from './dsp';

/** Gate: rise, hold for the length of the note, fall. */
const hold = (t: number, length: number, attack: number, release: number): number =>
  Math.min(1, t / attack) * (t < length ? 1 : Math.exp(-(t - length) / release));

export type BassStyle = 'round' | 'eight' | 'saw' | 'pluck';

/** `slideTo` bends the end of the note towards another pitch, as an 808 does. */
export function bass(style: BassStyle, midi: number, length: number, slideTo: number | null): Float32Array {
  const out = seconds(length + 0.08);
  const saw = new Saw(0.25);
  const low = new Biquad('low', 400, 1);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const bend = slideTo === null ? 0 : (slideTo - midi) / (1 + Math.exp(-(t - length * 0.72) * 45));
    const f = hz(midi + bend);
    phase += f / SR;
    const sine = Math.sin(2 * Math.PI * phase);
    let v: number;
    if (style === 'round') v = (sine + 0.32 * Math.sin(4 * Math.PI * phase) * Math.exp(-t / 0.25) + 0.12 * Math.sin(6 * Math.PI * phase) * Math.exp(-t / 0.12)) * Math.exp(-t / 0.9);
    else if (style === 'eight') v = Math.tanh((sine + 0.12 * Math.sin(4 * Math.PI * phase)) * 1.7) * Math.exp(-t / 1.1) * (1 + 0.5 * Math.exp(-t / 0.02));
    else {
      if (i % 32 === 0) low.set('low', Math.min(6000, f * (style === 'saw' ? 3 + 5 * Math.exp(-t / 0.09) : 2 + 9 * Math.exp(-t / 0.045))), style === 'saw' ? 1.3 : 1.7);
      v = low.step(saw.step(f)) * 0.7 + sine * 0.75;
      if (style === 'pluck') v *= Math.exp(-t / 0.28);
    }
    out[i] = v * hold(t, length, 0.004, 0.018);
  }
  return normalize(style === 'saw' ? drive(out, 1.2) : out);
}

export type ToneStyle = 'epiano' | 'pad' | 'pluck' | 'strings' | 'harmonium' | 'flute' | 'organ' | 'bell';

/** One note in stereo. The width comes from detuned voices spread left and right. */
export function tone(style: ToneStyle, midi: number, length: number, random: Random): [Float32Array, Float32Array] {
  const tail = { epiano: 0.5, pad: 0.6, pluck: 0.25, strings: 0.35, harmonium: 0.12, flute: 0.1, organ: 0.08, bell: 1.1 }[style];
  const left = seconds(length + tail);
  const right = new Float32Array(left.length);
  const f = hz(midi);
  if (style === 'pad' || style === 'strings' || style === 'pluck' || style === 'organ') {
    const spread = { pad: 0.09, strings: 0.07, pluck: 0.05, organ: 0.03 }[style];
    const voices = Array.from({ length: 6 }, (_, v) => ({ saw: new Saw(random.next()), tune: 2 ** (((v / 5) * 2 - 1) * spread / 12), pan: v % 2 === 0 ? 0.22 : 0.78 }));
    const filters = [new Biquad('low', 900, 0.8), new Biquad('low', 900, 0.8)];
    for (let i = 0; i < left.length; i++) {
      const t = i / SR;
      if (i % 64 === 0) {
        const open = style === 'pad' ? 500 + f * 2.2 + 500 * Math.min(1, t / 1.2)
          : style === 'strings' ? 900 + f * 3.5
            : style === 'organ' ? 700 + f * 4 * Math.exp(-t / 0.08) : 350 + f * 9 * Math.exp(-t / 0.075);
        for (const x of filters) x.set('low', Math.min(9000, open), style === 'pluck' ? 1.5 : 0.8);
      }
      let l = 0, r = 0;
      const vibrato = style === 'strings' ? 1 + 0.0028 * Math.sin(2 * Math.PI * 5.4 * t) * Math.min(1, t / 0.4) : 1;
      for (const v of voices) { const s = v.saw.step(f * v.tune * vibrato); l += s * (1 - v.pan); r += s * v.pan; }
      const e = style === 'pad' ? hold(t, length, 0.09, 0.22) : style === 'strings' ? hold(t, length, 0.05, 0.12)
        : style === 'organ' ? hold(t, length, 0.004, 0.03) : hold(t, length, 0.002, 0.08) * Math.exp(-t / 0.32);
      left[i] = filters[0]!.step(l) * e;
      right[i] = filters[1]!.step(r) * e;
    }
  } else if (style === 'epiano' || style === 'bell') {
    const ratio = style === 'bell' ? 3.51 : 1;
    const tine = style === 'bell' ? 7.1 : 14;
    for (let i = 0; i < left.length; i++) {
      const t = i / SR;
      const p = 2 * Math.PI * f * t;
      const index = style === 'bell' ? 1.9 * Math.exp(-t / 0.4) : 1.25 * Math.exp(-t / 0.35) + 0.15;
      const v = Math.sin(p + index * Math.sin(p * ratio)) + 0.13 * Math.sin(p * tine) * Math.exp(-t / 0.05);
      const e = hold(t, length, 0.002, style === 'bell' ? 0.35 : 0.14) * Math.exp(-t / (style === 'bell' ? 0.7 : 1.3));
      const sway = 0.22 * Math.sin(2 * Math.PI * 4.6 * t);
      left[i] = v * e * (0.8 + sway);
      right[i] = v * e * (0.8 - sway);
    }
  } else {
    // Reeds and flute: he played harmonium for years, so the beating between two reeds matters.
    const vibrato = style === 'flute' ? 0.0045 : 0;
    const partials = style === 'harmonium' ? [1, 0.72, 0.55, 0.42, 0.3, 0.24, 0.17, 0.12, 0.09, 0.06] : [1, 0.28, 0.12, 0.05, 0.02];
    const phases = partials.map(() => random.next());
    const air = new Biquad('band', Math.min(9000, f * 3), 1.2);
    let phase = 0, second = 0;
    for (let i = 0; i < left.length; i++) {
      const t = i / SR;
      const glide = style === 'flute' ? -0.35 * Math.exp(-t / 0.035) : 0;
      const now = hz(midi + glide) * (1 + vibrato * Math.sin(2 * Math.PI * 5.1 * t) * Math.min(1, t / 0.35));
      phase += now / SR;
      second += (now * 1.0026) / SR;
      let a = 0, b = 0;
      for (let k = 0; k < partials.length; k++) {
        if (now * (k + 1) > 12000) break;
        a += partials[k]! * Math.sin(2 * Math.PI * (phase * (k + 1) + phases[k]!));
        b += partials[k]! * Math.sin(2 * Math.PI * (second * (k + 1) + phases[k]! * 0.7));
      }
      const breath = style === 'flute' ? air.step(random.both()) * (0.35 * Math.exp(-t / 0.05) + 0.09) : 0;
      const bellows = style === 'harmonium' ? 1 + 0.035 * Math.sin(2 * Math.PI * 2.3 * t) : 1;
      const e = hold(t, length, style === 'harmonium' ? 0.025 : 0.035, style === 'harmonium' ? 0.035 : 0.04) * bellows;
      left[i] = (a * 0.75 + b * 0.35 + breath) * e;
      right[i] = (a * 0.35 + b * 0.75 + breath) * e;
    }
  }
  let top = 0;
  for (let i = 0; i < left.length; i++) top = Math.max(top, Math.abs(left[i]!), Math.abs(right[i]!));
  for (let i = 0; i < left.length; i++) { left[i]! /= top || 1; right[i]! /= top || 1; }
  return [left, right];
}

/** Formants of five vowels for a medium voice: frequency, bandwidth, level. */
const VOWELS = {
  a: [[760, 90, 1], [1180, 110, 0.55], [2600, 150, 0.28], [3400, 200, 0.16]],
  e: [[480, 80, 1], [1950, 120, 0.42], [2650, 160, 0.3], [3500, 220, 0.16]],
  i: [[310, 65, 1], [2250, 130, 0.32], [2950, 180, 0.3], [3600, 220, 0.18]],
  o: [[470, 80, 1], [860, 95, 0.5], [2500, 150, 0.14], [3300, 210, 0.09]],
  u: [[340, 70, 1], [720, 90, 0.32], [2350, 150, 0.08], [3250, 210, 0.05]],
} as const;
export type Vowel = keyof typeof VOWELS;

export interface SungNote { midi: number; start: number; length: number; vowel: Vowel; /** Start with a soft consonant instead of joining the note before. */ fresh: boolean }

/**
 * A sung line. One glottal source runs through moving formants, notes glide into each other (meend),
 * and vibrato arrives late on long notes, as a singer does it.
 */
export function sing(notes: SungNote[], total: number, random: Random, glide = 0.045): Float32Array {
  const out = seconds(total);
  const bank = VOWELS.a.map(([f, w]) => new Biquad('band', f, f / w));
  const now = VOWELS.a.map(([f, w, g]) => [f, w, g] as [number, number, number]);
  const air = new Biquad('band', 5200, 0.8);
  const source = new Saw(0);
  const soften = new Biquad('low', 2100, 0.6);
  let pitch = notes[0]?.midi ?? 60;
  let level = 0;
  let wander = 0;
  let index = -1;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    while (index + 1 < notes.length && t >= notes[index + 1]!.start) {
      index++;
      if (notes[index]!.fresh) pitch = notes[index]!.midi - 0.8;
    }
    const note = notes[index];
    if (!note) continue;
    const age = t - note.start;
    const sounding = age < note.length;
    pitch += (note.midi - pitch) * (1 - Math.exp(-1 / (glide * SR)));
    const goal = sounding ? (note.fresh && age < 0.022 ? 0.12 : 1) * (0.86 + 0.14 * Math.exp(-age / 0.15)) : 0;
    level += (goal - level) * (1 - Math.exp(-1 / ((sounding ? 0.014 : 0.05) * SR)));
    if (level < 1e-4 && !sounding) continue;
    if (i % 64 === 0) {
      wander += (random.both() * 0.05 - wander) * 0.06;
      VOWELS[note.vowel].forEach(([f, w, g], k) => {
        const n = now[k]!;
        n[0] += (f - n[0]) * 0.05; n[1] += (w - n[1]) * 0.05; n[2] += (g - n[2]) * 0.05;
        bank[k]!.set('band', n[0], n[0] / n[1]);
      });
    }
    const vibrato = 0.28 * Math.sin(2 * Math.PI * 5.3 * t) * Math.min(1, Math.max(0, age - 0.22) / 0.35);
    const voice = soften.step(source.step(hz(pitch + vibrato + wander)));
    const breath = air.step(random.both()) * (note.fresh ? 0.5 * Math.exp(-age / 0.03) + 0.03 : 0.03);
    let v = 0;
    for (let k = 0; k < bank.length; k++) v += bank[k]!.step(voice + breath * 0.3) * now[k]![2];
    out[i] = (v + breath * 0.25) * level;
  }
  return out;
}
