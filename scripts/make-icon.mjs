// Draws build/icon.ico: his two decks, one blue and one coral, overlapping where they blend.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { root } from './root.mjs';

const BACK = [29, 25, 22], BLUE = [111, 187, 234], CORAL = [242, 131, 106], LIGHT = [240, 231, 218], DARK = [19, 16, 14];
/** Colour and opacity at a point of the unit square. */
function at(x, y) {
  const r = 0.2;
  const dx = Math.max(Math.abs(x - 0.5) - (0.5 - r), 0), dy = Math.max(Math.abs(y - 0.5) - (0.5 - r), 0);
  if (dx * dx + dy * dy > r * r) return [0, 0, 0, 0];
  const left = Math.hypot(x - 0.335, y - 0.5), right = Math.hypot(x - 0.665, y - 0.5);
  const R = 0.235;
  let c = BACK;
  if (left < R) c = BLUE;
  if (right < R) c = left < R ? LIGHT : CORAL;
  // The hole of each record.
  if (left < 0.048 || right < 0.048) c = DARK;
  return [...c, 255];
}
function png(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const n = 6;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0, 0];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const p = at((x + (i + 0.5) / n) / size, (y + (j + 0.5) / n) / size);
      for (let k = 0; k < 3; k++) sum[k] += p[k] * p[3];
      sum[3] += p[3];
    }
    const o = y * (size * 4 + 1) + 1 + x * 4;
    for (let k = 0; k < 3; k++) raw[o + k] = sum[3] ? Math.round(sum[k] / sum[3]) : 0;
    raw[o + 3] = Math.round(sum[3] / (n * n));
  }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = sizes.map(png);
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const o = 6 + i * 16;
  header.set([size % 256, size % 256, 0, 0, 1, 0, 32, 0], o);
  header.writeUInt32LE(images[i].length, o + 8); header.writeUInt32LE(offset, o + 12);
  offset += images[i].length;
});
mkdirSync(join(root, 'build'), { recursive: true });
writeFileSync(join(root, 'build/icon.ico'), Buffer.concat([header, ...images]));
if (process.argv[2]) writeFileSync(process.argv[2], images[images.length - 1]);
