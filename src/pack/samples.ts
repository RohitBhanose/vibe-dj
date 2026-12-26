import { DrumKit, riser as sweep, type Drum } from './drums';
import { addInto, Random } from './dsp';

export const SAMPLE_NAMES = ['Air horn', 'Siren', 'Riser', 'Sub drop', 'Dhol fill', 'Claps', 'Ghungroo', 'Rewind'] as const;
const SR = 44100;
const TAU = Math.PI * 2;

const make = (seconds: number, at: (t: number, i: number) => number): Float32Array => {
  const out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) out[i] = at(i / SR, i);
  return out;
};
const tidy = (data: Float32Array, peak = 0.8): Float32Array => {
  let top = 0;
  for (const v of data) top = Math.max(top, Math.abs(v));
  const n = data.length;
  for (let i = 0; i < n; i++) data[i]! *= (peak / (top || 1)) * Math.min(1, i / 60, (n - i) / 400);
  return data;
};
const saw = (phase: number): number => 2 * (phase - Math.floor(phase + 0.5));

function airHorn(): Float32Array {
  // Three reeds, slightly out of tune, that sag at the end like a can running low.
  const notes = [466.2, 587.3, 698.5].flatMap((f) => [f, f * 1.006]);
  const phases = notes.map(() => 0);
  let low = 0;
  return tidy(make(1.15, (t) => {
    const bend = 1 - 0.05 * Math.exp(-t * 28) - 0.03 * Math.max(0, t - 0.85) * 4;
    let v = 0;
    notes.forEach((f, k) => { phases[k]! += (f * bend) / SR; v += saw(phases[k]!); });
    const gate = t < 0.13 ? 1 : t < 0.17 ? 0.05 : t < 0.3 ? 1 : t < 0.34 ? 0.05 : Math.min(1, (1.15 - t) / 0.25);
    low += (Math.tanh(v * 0.7) - low) * 0.45;
    return low * gate;
  }));
}

function siren(): Float32Array {
  let phase = 0;
  return tidy(make(2.4, (t) => {
    phase += (620 + 330 * Math.sin(TAU * 1.25 * t - Math.PI / 2)) / SR;
    const v = Math.sin(TAU * phase) + 0.35 * Math.sin(TAU * phase * 2) + 0.15 * Math.sin(TAU * phase * 3);
    return v * Math.min(1, (2.4 - t) / 0.6);
  }), 0.6);
}

function riser(): Float32Array {
  const out = sweep(4, new Random(5));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const x = i / out.length;
    phase += (180 * 2 ** (x * 2.2)) / SR;
    out[i] = out[i]! + 0.22 * saw(phase) * x * x;
  }
  return tidy(out, 0.7);
}

function subDrop(): Float32Array {
  let phase = 0;
  return tidy(make(1.8, (t) => {
    phase += (32 + 70 * Math.exp(-t * 2.4)) / SR;
    return Math.tanh(1.6 * Math.sin(TAU * phase)) * Math.exp(-t * 1.3);
  }), 0.9);
}

/** Sixteenths at 120 BPM played by the drum kit of the practice tracks. X loud, x normal. */
function played(seed: number, parts: Partial<Record<Drum, string>>, levels: Partial<Record<Drum, number>>, tail: number): Float32Array {
  const kit = new DrumKit(seed);
  const random = new Random(seed);
  const step = 0.125;
  const steps = Math.max(...Object.values(parts).map((p) => p.length));
  const out = new Float32Array(Math.round((steps * step + tail) * SR));
  for (const [drum, pattern] of Object.entries(parts) as [Drum, string][]) {
    [...pattern].forEach((c, i) => {
      if (c === '.') return;
      const at = (i + (i % 2 ? 0.2 : 0)) * step + random.next() * 0.004;
      addInto(out, kit.get(drum, i), Math.round(at * SR), (levels[drum] ?? 1) * (c === 'X' ? 1 : 0.6) * (0.92 + random.next() * 0.16));
    });
  }
  return out;
}

const dholFill = (): Float32Array => tidy(played(9, { dholbass: 'X.....x.X.x.X.xxX', dholtreble: 'X.xxX.xxXxxxXXXXX' }, { dholtreble: 0.6 }, 0.4), 0.85);
const claps = (): Float32Array => {
  const out = played(13, { clap: 'X.X.X' }, {}, 0.5);
  // A few late hands turn one clap into a crowd.
  const crowd = new Float32Array(out.length);
  for (const [late, level] of [[0, 1], [0.011, 0.7], [0.019, 0.6], [0.031, 0.4]] as const) addInto(crowd, out, Math.round(late * SR), level);
  return tidy(crowd, 0.75);
};
const ghungroo = (): Float32Array => tidy(played(17, { ghungroo: 'X.xxX.xxX' }, {}, 0.6), 0.55);

function rewind(): Float32Array {
  // A record pulled back: a chattering tone and groove noise that climb and stop dead.
  const random = new Random(21);
  let phase = 0, low = 0;
  return tidy(make(0.95, (t) => {
    const speed = Math.sin(Math.min(1, t / 0.9) * Math.PI) ** 0.7 * 3.4;
    phase += (210 * speed) / SR;
    low += (random.next() * 2 - 1 - low) * Math.min(0.9, 0.12 + speed * 0.16);
    const chop = 0.6 + 0.4 * Math.sin(TAU * phase * 0.12);
    return (saw(phase) * 0.6 + saw(phase * 1.498) * 0.4 + low * 0.7) * chop * Math.min(1, speed);
  }), 0.65);
}

const MAKERS = [airHorn, siren, riser, subDrop, dholFill, claps, ghungroo, rewind];

/** The eight sounds of the sampler, mono at 44.1 kHz. */
export const makeSample = (slot: number): Float32Array => MAKERS[slot]!();
