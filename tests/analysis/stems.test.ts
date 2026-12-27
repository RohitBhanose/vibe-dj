import { expect, test } from 'vitest';
import { mixdown } from '@/analysis';
import { roughSplit } from '@/analysis/rough-stems';
import { compose } from '@/pack/compose';
import { songBySlug } from '@/pack/songs-lookup';
import { STEMS, type StemName, type TrackAudio } from '@/shared/types';

const LONG = 44100 * 14;

/** How alike two signals are, 1 for the same and 0 for nothing in common. */
function alike(a: Float32Array, b: Float32Array): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i]! * b[i]!; aa += a[i]! ** 2; bb += b[i]! ** 2; }
  return ab / Math.sqrt(aa * bb + 1e-12);
}
const mono = (audio: TrackAudio['parts'], stem: StemName, from = 0): Float32Array => {
  const { channels } = audio.find((p) => p.stem === stem)!;
  const [l, r] = [channels[0]!, channels[1] ?? channels[0]!];
  const scale = l instanceof Int16Array ? 1 / 32768 : 1;
  return Float32Array.from({ length: LONG }, (_, i) => (((l[from + i] ?? 0) + (r[from + i] ?? 0)) / 2) * scale);
};

test('B5 without the real separator, the rough split pulls the parts apart and loses nothing', () => {
  const piece = compose(songBySlug('front-row-baraat')!);
  const full = mixdown(piece.audio);
  // The stretch where the voice sings most.
  const voice = piece.audio.parts.find((p) => p.stem === 'vocal')!.channels[0]!;
  let from = 0, most = 0;
  for (let at = 0; at + LONG < voice.length; at += 44100 * 4) { let sum = 0; for (let i = at; i < at + LONG; i += 7) sum += Math.abs(voice[i]!); if (sum > most) { most = sum; from = at; } }
  const [left, right] = [full.left.slice(from, from + LONG), full.right.slice(from, from + LONG)];
  const parts = roughSplit(left, right, 44100);
  const rough = Object.fromEntries(STEMS.map((s) => [s, mono(parts, s)])) as Record<StemName, Float32Array>;
  const mix = Float32Array.from(left, (l, i) => (l + right[i]!) / 2);
  const sum = Float32Array.from(mix, (_, i) => STEMS.reduce((all, s) => all + rough[s][i]!, 0));
  expect(alike(sum, mix)).toBeGreaterThan(0.999);
  // Each true part is found more clearly in its own rough part than in the whole song, and far less in the other parts.
  for (const stem of ['vocal', 'drums', 'bass'] as const) {
    const truth = mono(piece.audio.parts, stem, from);
    const own = alike(rough[stem], truth);
    expect(own, stem).toBeGreaterThan(alike(mix, truth));
    for (const o of STEMS) if (o !== stem) expect(own, `${stem} against ${o}`).toBeGreaterThan(alike(rough[o], truth) + 0.1);
  }
});
