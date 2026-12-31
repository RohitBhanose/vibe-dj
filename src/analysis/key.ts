import { Fft } from './fft';

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
/** Camelot number of each major key, C first. A minor key shares the number of its relative major. */
const CAMELOT = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const correlate = (a: number[], b: number[]): number => {
  const ma = a.reduce((x, y) => x + y, 0) / 12;
  const mb = b.reduce((x, y) => x + y, 0) / 12;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < 12; i++) { ab += (a[i]! - ma) * (b[i]! - mb); aa += (a[i]! - ma) ** 2; bb += (b[i]! - mb) ** 2; }
  return ab / Math.sqrt(aa * bb || 1);
};

/** Chroma from spectral peaks between 100 Hz and 1.1 kHz, matched against the Krumhansl profiles. */
export function findKey(mono: Float32Array, sampleRate: number): string {
  const size = 16384;
  const fft = new Fft(size);
  const chroma = new Array<number>(12).fill(0);
  const from = Math.ceil((100 * size) / sampleRate);
  const to = Math.floor((1100 * size) / sampleRate);
  const power = new Float32Array(to + 2);
  for (let start = 0; start + size <= mono.length; start += size) {
    fft.forward(mono, start);
    for (let k = from - 1; k <= to + 1; k++) power[k] = Math.hypot(fft.re[k]!, fft.im[k]!);
    for (let k = from; k <= to; k++) {
      const p = power[k]!;
      if (p <= power[k - 1]! || p < power[k + 1]!) continue;
      const shift = (0.5 * (power[k - 1]! - power[k + 1]!)) / (power[k - 1]! - 2 * p + power[k + 1]! || 1);
      const midi = 69 + 12 * Math.log2(((k + shift) * sampleRate) / size / 440);
      chroma[((Math.round(midi) % 12) + 12) % 12]! += Math.sqrt(p) * (1 - Math.abs(midi - Math.round(midi)));
    }
  }
  let best = -2, key = '8A';
  for (let root = 0; root < 12; root++) {
    const turned = chroma.map((_, i) => chroma[(i + root) % 12]!);
    for (const [profile, letter] of [[MAJOR, 'B'], [MINOR, 'A']] as const) {
      const score = correlate(turned, profile);
      if (score > best) { best = score; key = `${CAMELOT[letter === 'B' ? root : (root + 3) % 12]}${letter}`; }
    }
  }
  return key;
}

/** The Camelot number of a key given as a note, 0 for C, and major or minor. */
export const camelotOf = (note: number, major: boolean): string => `${CAMELOT[major ? note : (note + 3) % 12]}${major ? 'B' : 'A'}`;

/** 8A becomes "A minor". */
export function keyName(camelot: string): string {
  const major = CAMELOT.indexOf(Number.parseInt(camelot, 10));
  return camelot.endsWith('B') ? `${NAMES[major]} major` : `${NAMES[(major + 9) % 12]} minor`;
}
