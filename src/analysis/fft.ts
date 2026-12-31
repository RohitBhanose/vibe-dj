/** In-place radix-2 FFT for real input packed as complex numbers with a zero imaginary part. */
export class Fft {
  private readonly cos: Float32Array;
  private readonly sin: Float32Array;
  private readonly order: Uint32Array;
  readonly window: Float32Array;
  readonly re: Float32Array;
  readonly im: Float32Array;

  constructor(readonly size: number) {
    this.cos = Float32Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size));
    this.sin = Float32Array.from({ length: size / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / size));
    this.window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    this.re = new Float32Array(size);
    this.im = new Float32Array(size);
    const bits = Math.log2(size);
    this.order = Uint32Array.from({ length: size }, (_, i) => {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      return r;
    });
  }

  /** Windowed transform of `data` from `start`. The result is left in `re` and `im`. */
  forward(data: Float32Array, start: number, windowed = true): void {
    for (let i = 0; i < this.size; i++) {
      const j = this.order[i]!;
      this.re[j] = (data[start + i] ?? 0) * (windowed ? this.window[i]! : 1);
      this.im[j] = 0;
    }
    this.butterflies(1);
  }

  /** Two real pieces in the time of one: the first ends up in the even part of the spectrum, the second in the odd part. */
  forwardPair(data: Float32Array, first: number, second: number, a: Float32Array, b: Float32Array): void {
    const { re, im, order, window, size } = this;
    for (let i = 0; i < size; i++) {
      const j = order[i]!;
      re[j] = (data[first + i] ?? 0) * window[i]!;
      im[j] = (data[second + i] ?? 0) * window[i]!;
    }
    this.butterflies(1);
    for (let k = 1; k <= size / 2; k++) {
      const n = (size - k) % size;
      const p = re[k]! + re[n]!, q = im[k]! - im[n]!, r = im[k]! + im[n]!, s = re[n]! - re[k]!;
      a[k] = Math.sqrt(p * p + q * q) / 2;
      b[k] = Math.sqrt(r * r + s * s) / 2;
    }
  }

  /** Transform back from `re` and `im`, leaving the signal in `re`. */
  inverse(): void {
    const { re, im, order, size } = this;
    for (let i = 0; i < size; i++) {
      const j = order[i]!;
      if (j > i) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; }
    }
    this.butterflies(-1);
    for (let i = 0; i < size; i++) { re[i]! /= size; im[i]! /= size; }
  }

  private butterflies(sign: 1 | -1): void {
    const { re, im, cos, sin, size } = this;
    for (let span = 1; span < size; span <<= 1) {
      const stride = size / (span * 2);
      for (let start = 0; start < size; start += span * 2) {
        for (let k = 0; k < span; k++) {
          const c = cos[k * stride]!;
          const s = -sign * sin[k * stride]!;
          const a = start + k;
          const b = a + span;
          const xr = re[b]! * c - im[b]! * s;
          const xi = re[b]! * s + im[b]! * c;
          re[b] = re[a]! - xr; im[b] = im[a]! - xi;
          re[a]! += xr; im[a]! += xi;
        }
      }
    }
  }
}
