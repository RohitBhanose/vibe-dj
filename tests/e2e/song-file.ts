import { writeFileSync } from 'node:fs';

const RATE = 22050;
/** A plain song as a WAV file: kick on every beat, snare on 2 and 4, an open hat between them, and a new chord every bar. */
export function song(path: string, bpm: number, strength: number, beats = 300): void {
  const total = Math.round((beats * 60 * RATE) / bpm + 0.2 * RATE);
  const pcm = Buffer.alloc(44 + total * 2);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + total * 2, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(RATE, 24); pcm.writeUInt32LE(RATE * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(total * 2, 40);
  const roots = [55, 43.65, 65.41, 49];
  let noise = 1;
  for (let i = 0; i < total; i++) {
    const beat = ((i / RATE - 0.1) * bpm) / 60;
    const n = Math.floor(beat), t = ((beat - n) * 60) / bpm;
    noise = (noise * 16807) % 2147483647;
    const hiss = noise / 1073741824 - 1;
    const root = roots[Math.floor(Math.max(0, n) / 4) % 4]!;
    const half = Math.max(0, t - 30 / bpm);
    let x = n < 0 ? 0 : 0.6 * Math.exp(-t * 14) * Math.sin(2 * Math.PI * (50 * t + 6 * (1 - Math.exp(-t * 30))));
    if (n >= 0 && n % 2 === 1) x += 0.3 * hiss * Math.exp(-t * 22);
    if (half > 0) x += 0.12 * hiss * Math.exp(-half * 40);
    if (n >= 0) x += 0.12 * Math.sin((2 * Math.PI * root * 2 * i) / RATE) + 0.07 * Math.sin((2 * Math.PI * root * 5 * i) / RATE) + 0.07 * Math.sin((2 * Math.PI * root * 6 * i) / RATE);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x * strength)) * 32000), 44 + i * 2);
  }
  writeFileSync(path, pcm);
}
