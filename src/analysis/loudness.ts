/** RMS in dBFS of the loudest half of 0.4 s blocks: how loud the track is when it is really playing. */
export function loudness(left: Float32Array, right: Float32Array, sampleRate: number): number {
  const size = Math.round(0.4 * sampleRate);
  const blocks: number[] = [];
  for (let start = 0; start + size <= left.length; start += size) {
    let sum = 0;
    for (let i = start; i < start + size; i++) sum += left[i]! * left[i]! + right[i]! * right[i]!;
    blocks.push(sum / (2 * size));
  }
  if (blocks.length === 0) return -70;
  blocks.sort((a, b) => b - a);
  const half = blocks.slice(0, Math.max(1, Math.floor(blocks.length / 2)));
  return Math.max(-70, 10 * Math.log10(half.reduce((a, b) => a + b, 0) / half.length + 1e-12));
}

/** Integrated loudness after ITU-R BS.1770: K weighting, 0.4 s blocks, absolute and relative gate. */
export function lufs(left: Float32Array, right: Float32Array, sampleRate: number): number {
  const block = Math.round(0.4 * sampleRate);
  const hop = Math.round(0.1 * sampleRate);
  const steps = Math.floor(left.length / hop);
  const energy = new Float64Array(steps);
  const design = (f0: number, q: number, gain: number | null): number[] => {
    const k = Math.tan((Math.PI * f0) / sampleRate);
    if (gain === null) { const a0 = 1 + k / q + k * k; return [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]; }
    const vh = 10 ** (gain / 20), vb = vh ** 0.4996667741545416, a0 = 1 + k / q + k * k;
    return [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  };
  const shelf = design(1681.974450955533, 0.7071752369554196, 3.999843853973347);
  const pass = design(38.13547087602444, 0.5003270373238773, null);
  for (const data of [left, right]) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
    for (let s = 0; s < steps; s++) {
      let sum = 0;
      for (let i = s * hop; i < (s + 1) * hop; i++) {
        const x = data[i]!;
        const y = shelf[0]! * x + shelf[1]! * x1 + shelf[2]! * x2 - shelf[3]! * y1 - shelf[4]! * y2;
        const z = pass[0]! * y + pass[1]! * y1 + pass[2]! * y2 - pass[3]! * z1 - pass[4]! * z2;
        x2 = x1; x1 = x; y2 = y1; y1 = y; z2 = z1; z1 = z;
        sum += z * z;
      }
      energy[s]! += sum;
    }
  }
  const blocks: number[] = [];
  for (let s = 0; s + 4 <= steps; s++) blocks.push((energy[s]! + energy[s + 1]! + energy[s + 2]! + energy[s + 3]!) / block);
  const level = (list: number[]): number => -0.691 + 10 * Math.log10(list.reduce((a, b) => a + b, 0) / Math.max(1, list.length) + 1e-12);
  const loud = blocks.filter((b) => level([b]) > -70);
  if (loud.length === 0) return -70;
  const gate = level(loud) - 10;
  return level(loud.filter((b) => level([b]) > gate));
}
