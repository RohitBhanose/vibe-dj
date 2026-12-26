/** Small building blocks for the practice track instruments. Everything is written for 44.1 kHz mono. */
export const SR = 44100;

export class Random {
  constructor(private state: number) {}
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** -1 to 1 */
  both(): number { return this.next() * 2 - 1; }
  range(low: number, high: number): number { return low + (high - low) * this.next(); }
  pick<T>(items: readonly T[]): T { return items[Math.floor(this.next() * items.length)]!; }
}

export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

type Kind = 'low' | 'high' | 'band' | 'peak';

/** Biquad after the RBJ cookbook. */
export class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  constructor(kind: Kind, frequency: number, q = 0.707, gainDb = 0) { this.set(kind, frequency, q, gainDb); }
  set(kind: Kind, frequency: number, q = 0.707, gainDb = 0): void {
    const w = (2 * Math.PI * Math.min(frequency, SR * 0.47)) / SR;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    let b0: number, b1 = 0, b2: number, a0 = 1 + alpha, a2 = 1 - alpha;
    if (kind === 'low') { b1 = 1 - cos; b0 = b2 = b1 / 2; }
    else if (kind === 'high') { b1 = -(1 + cos); b0 = b2 = -b1 / 2; }
    else if (kind === 'band') { b0 = alpha; b2 = -alpha; }
    else {
      const a = 10 ** (gainDb / 40);
      b0 = 1 + alpha * a; b1 = -2 * cos; b2 = 1 - alpha * a; a0 = 1 + alpha / a; a2 = 1 - alpha / a;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = (-2 * cos) / a0; this.a2 = a2 / a0;
  }
  step(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

export function filter(data: Float32Array, kind: Kind, frequency: number, q = 0.707, gainDb = 0): Float32Array {
  const f = new Biquad(kind, frequency, q, gainDb);
  for (let i = 0; i < data.length; i++) data[i] = f.step(data[i]!);
  return data;
}

/** Band-limited saw: the step is rounded off with a polynomial. */
export class Saw {
  constructor(private phase = 0) {}
  step(frequency: number): number {
    const d = frequency / SR;
    this.phase += d;
    if (this.phase >= 1) this.phase -= 1;
    const p = this.phase;
    let v = 2 * p - 1;
    if (p < d) { const t = p / d; v -= t + t - t * t - 1; } else if (p > 1 - d) { const t = (p - 1) / d; v -= t * t + t + t + 1; }
    return v;
  }
}

export const seconds = (s: number): Float32Array => new Float32Array(Math.max(1, Math.round(s * SR)));

/** Fast rise, exponential fall, and a short fade at the very end so no sound is cut off. */
export function shape(data: Float32Array, attack: number, decay: number, release = 0.01): Float32Array {
  const a = attack * SR;
  const r = release * SR;
  for (let i = 0; i < data.length; i++) {
    data[i]! *= Math.min(1, i / Math.max(1, a)) * Math.exp(-i / (decay * SR)) * Math.min(1, (data.length - i) / r);
  }
  return data;
}

export function peak(data: Float32Array): number {
  let m = 0;
  for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]!); if (v > m) m = v; }
  return m;
}

export function normalize(data: Float32Array, to = 1): Float32Array {
  const p = peak(data);
  if (p > 0) for (let i = 0; i < data.length; i++) data[i]! *= to / p;
  return data;
}

export function drive(data: Float32Array, amount: number): Float32Array {
  const scale = 1 / Math.tanh(amount);
  for (let i = 0; i < data.length; i++) data[i] = Math.tanh(data[i]! * amount) * scale;
  return data;
}

export function addInto(target: Float32Array, source: Float32Array, at: number, gain: number): void {
  const start = Math.round(at);
  const from = Math.max(0, -start);
  const to = Math.min(source.length, target.length - start);
  for (let i = from; i < to; i++) target[start + i]! += source[i]! * gain;
}
