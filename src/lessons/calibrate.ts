/**
 * The typical time from a click to its tap, in seconds.
 * The first two taps are left out, because everyone starts by listening.
 */
export function medianOffset(clicks: number[], taps: number[], beat: number): number | null {
  const offsets = taps.map((t) => t - clicks.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), clicks[0] ?? 0))
    .filter((off) => Math.abs(off) < beat * 0.45).slice(2).sort((a, b) => a - b);
  if (offsets.length < 6) return null;
  const middle = Math.floor(offsets.length / 2);
  return offsets.length % 2 === 1 ? offsets[middle]! : (offsets[middle - 1]! + offsets[middle]!) / 2;
}
