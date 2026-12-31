import { expect, test } from 'vitest';
import { DeckCore } from '@/audio/deck-core';
import { buffersOf, SongMemory } from '@/audio/song-memory';
import { SONG_MEMORY } from '@/shared/tuning';
import type { AudioPart } from '@/shared/types';

const song = (length: number, value = 0.5): AudioPart[] => [{ stem: 'mix', channels: [new Float32Array(length).fill(value), new Float32Array(length).fill(-value)] }];

test('a deck gives a song back as soon as another one arrives or it is taken off, and never twice', () => {
  const core = new DeckCore(44100);
  const back: AudioPart[][] = [];
  core.onDone = (parts) => back.push(parts);
  const [a, b] = [song(1000), song(2000)];
  core.post({ type: 'load', parts: a, length: 1000, seq: 1 });
  expect(back).toEqual([]);
  core.post({ type: 'load', parts: b, length: 2000, seq: 2 });
  expect(back).toEqual([a]);
  core.post({ type: 'unload', seq: 3 });
  core.post({ type: 'unload', seq: 4 });
  expect(back).toEqual([a, b]);
});

test('a song that leaves while it plays still fades out, although its memory is gone', () => {
  const core = new DeckCore(44100);
  core.onDone = (parts) => { for (const c of parts[0]!.channels) c.fill(Number.NaN); };
  core.post({ type: 'load', parts: song(44100), length: 44100, seq: 1 });
  core.post({ type: 'play', seq: 2 });
  const out = (): [Float32Array, Float32Array] => [new Float32Array(128), new Float32Array(128)];
  for (let i = 0; i < 20; i++) core.process(out(), 128, (i * 128) / 44100);
  core.post({ type: 'unload', seq: 3 });
  const last = out();
  core.process(last, 128, (20 * 128) / 44100);
  expect(last[0][0]).toBeGreaterThan(0.4);
  expect([...last[0], ...last[1]].every(Number.isFinite)).toBe(true);
});

test('a copy goes into memory that came back, holds exactly the new song, and is never shared', () => {
  const memory = new SongMemory();
  const old = song(1500, 0.9);
  memory.give(buffersOf(old));
  const next: AudioPart[] = [{ stem: 'mix', channels: [new Float32Array([1, 2, 3]), new Float32Array(1200).fill(0.25)] }, { stem: 'vocal', channels: [new Int16Array(2500).fill(7)] }];
  const copy = memory.copy(next);
  expect(copy).toEqual(next);
  const [tiny, fits, whole] = buffersOf(copy);
  // Three samples do not take a piece that is 500 times too large.
  expect(tiny!.byteLength).toBe(12);
  expect(buffersOf(old)).toContain(fits);
  expect(buffersOf(old)).toContain(whole);
  expect(fits).not.toBe(whole);
  expect(memory.kept).toBe(0);
});

test('only as much memory is kept as one song needs', () => {
  const memory = new SongMemory();
  for (let i = 0; i < 30; i++) memory.give([new ArrayBuffer(8)]);
  expect(memory.kept).toBe(SONG_MEMORY.pieces);
  memory.give([new ArrayBuffer(0)]);
  expect(memory.kept).toBe(SONG_MEMORY.pieces);
});
