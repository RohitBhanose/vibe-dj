/** One second-order Butterworth filter as numbers: b0, b1, b2, a1, a2. */
function butterworth(high: boolean, frequency: number, sampleRate: number): readonly [number, number, number, number, number] {
  const w = (2 * Math.PI * frequency) / sampleRate;
  const alpha = Math.sin(w) / Math.SQRT2;
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const edge = (high ? 1 + cos : 1 - cos) / 2 / a0;
  return [edge, (high ? -2 : 2) * edge, edge, (-2 * cos) / a0, (1 - alpha) / a0];
}

/**
 * Takes the kick out of the drums, or leaves only the kick. A Linkwitz-Riley filter pair, 24 dB per octave, whose two halves
 * add up to all of the drums again. It needs no memory for more stems, so it works for every song that has a drum stem.
 */
export class DrumSplit {
  private readonly low: ReturnType<typeof butterworth>;
  private readonly high: ReturnType<typeof butterworth>;
  /** Two filters in a row for each half, two numbers each, for the left and the right side. */
  private state = new Float64Array(16);
  private readonly saved = new Float64Array(16);

  constructor(frequency: number, sampleRate: number) {
    this.low = butterworth(false, frequency, sampleRate);
    this.high = butterworth(true, frequency, sampleRate);
  }

  save(): void { this.saved.set(this.state); }
  restore(): void { this.state.set(this.saved); }

  /** `wet` is how much of the split is heard, 0 for the drums as they are. All three move slowly enough not to click. */
  process(line: Float32Array, n: number, side: 0 | 1, wet: Float32Array, kick: Float32Array, hihat: Float32Array): void {
    const s = this.state;
    const [lb0, lb1, lb2, a1, a2] = this.low;
    const [hb0, hb1, hb2] = this.high;
    const k = side * 8;
    for (let i = 0; i < n; i++) {
      const x = line[i]!;
      const l1 = lb0 * x + s[k]!;
      s[k] = lb1 * x - a1 * l1 + s[k + 1]!;
      s[k + 1] = lb2 * x - a2 * l1;
      const l2 = lb0 * l1 + s[k + 2]!;
      s[k + 2] = lb1 * l1 - a1 * l2 + s[k + 3]!;
      s[k + 3] = lb2 * l1 - a2 * l2;
      const h1 = hb0 * x + s[k + 4]!;
      s[k + 4] = hb1 * x - a1 * h1 + s[k + 5]!;
      s[k + 5] = hb2 * x - a2 * h1;
      const h2 = hb0 * h1 + s[k + 6]!;
      s[k + 6] = hb1 * h1 - a1 * h2 + s[k + 7]!;
      s[k + 7] = hb2 * h1 - a2 * h2;
      const w = wet[i]!;
      if (w > 0) line[i] = x * (1 - w) + (l2 * kick[i]! + h2 * hihat[i]!) * w;
    }
  }
}
