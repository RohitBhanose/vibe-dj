import { closeSync, openSync, readSync, writeSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { Mp3Encoder } from '@breezystack/lamejs';

/** WAV to 320 kbit/s MP3, piece by piece, so that an hour of music never has to fit in memory. */
const { from, to, sampleRate } = workerData as { from: string; to: string; sampleRate: number };
const input = openSync(from, 'r');
const output = openSync(to, 'w');
const encoder = new Mp3Encoder(2, sampleRate, 320);
const FRAMES = 1152 * 64;
const chunk = Buffer.alloc(FRAMES * 4);
let position = 44;
for (;;) {
  const read = readSync(input, chunk, 0, chunk.length, position);
  const frames = Math.floor(read / 4);
  if (frames === 0) break;
  position += frames * 4;
  const left = new Int16Array(frames);
  const right = new Int16Array(frames);
  for (let i = 0; i < frames; i++) { left[i] = chunk.readInt16LE(i * 4); right[i] = chunk.readInt16LE(i * 4 + 2); }
  const part = encoder.encodeBuffer(left, right);
  if (part.length > 0) writeSync(output, part);
}
const rest = encoder.flush();
if (rest.length > 0) writeSync(output, rest);
closeSync(input);
closeSync(output);
parentPort?.postMessage('done');
