import { describe, expect, test } from 'vitest';
import { hearVoice, introPlace, quietStretch, singsBetween, sungBeats, sungStretch, voiceEntry, type Voice } from '@/lessons/voice';
import { simpleGrid, timeAt } from '@/shared/music';

const RATE = 8000;
const grid = simpleGrid(120, 0.3);
const BEATS = 200;
/** A vocal stem of 200 beats: a tone as loud as `level` says for each beat, or silence. */
function stem(level: (beat: number) => number): Float32Array {
  const out = new Float32Array(Math.ceil(timeAt(grid, BEATS) * RATE));
  for (let i = 0; i < out.length; i++) out[i] = level(((i / RATE - 0.3) * grid.bpm) / 60) * Math.sin((2 * Math.PI * 220 * i) / RATE);
  return out;
}
const hear = (level: (beat: number) => number): Voice => hearVoice([stem(level)], RATE, grid);
const range = (from: number, to: number) => (beat: number): boolean => beat >= from && beat < to;

describe('where the voice is, from the vocal stem', () => {
  test('silence holds no voice', () => {
    const voice = hear(() => 0);
    expect(voice).toHaveLength(BEATS);
    expect(Math.max(...voice)).toBe(0);
    expect([sungStretch(voice), voiceEntry(voice), introPlace(voice)]).toEqual([null, null, null]);
    expect(quietStretch(voice, 8)).toBe(0);
  });

  test('a voice from beat 40 on is found where it is', () => {
    const voice = hear((b) => (b >= 40 ? 0.3 : 0));
    expect(voice.slice(36, 44)).toEqual([0, 0, 0, 0, 1, 1, 1, 1].map((x) => expect.closeTo(x, 0) as number));
    expect(voiceEntry(voice)).toBe(40);
    expect(sungStretch(voice)).toBe(64);
    expect([singsBetween(voice, 32, 40), singsBetween(voice, 36, 44), singsBetween(voice, 40.02, 40.1)]).toEqual([false, true, true]);
    // A phrase ahead of the quiet beats at 8, somebody sings at 40.
    expect(introPlace(voice)).toEqual({ from: 40, gap: 8 });
  });

  test('short gaps between words are not a part without a voice', () => {
    // Half a beat of breath in every beat, and two beats of rest after each six.
    const voice = hear((b) => (((b % 8) + 8) % 8 < 6 && b % 1 < 0.6 ? 0.3 : 0));
    expect(quietStretch(voice, 8)).toBeNull();
    expect(sungBeats(voice).slice(0, 192).every(Boolean)).toBe(true);
    expect(sungStretch(voice)).toBe(0);
  });

  test('what leaks in from the band at a low level is not a voice', () => {
    const voice = hear((b) => (range(64, 128)(b) ? 0.3 : 0.015));
    expect(voice.slice(0, 63).every((share) => share === 0)).toBe(true);
    expect(voice.slice(129).every((share) => share === 0)).toBe(true);
    expect([quietStretch(voice, 8), voiceEntry(voice), sungStretch(voice)]).toEqual([0, 64, 64]);
    // A song without any singer has only the leak, however much of it there is.
    expect(Math.max(...hear(() => 0.015))).toBe(0);
  });

  test('16 bit samples and two channels are heard the same', () => {
    const left = Int16Array.from(stem((b) => (b >= 40 ? 0.3 : 0.01)), (x) => Math.round(x * 32767));
    expect(voiceEntry(hearVoice([left, left], RATE, grid))).toBe(40);
  });

  test('a long rest, or a song that sings only now and then, is no stretch to sing through', () => {
    expect(sungStretch(hear((b) => (range(0, 12)(b) || range(20, 32)(b) ? 0.3 : 0)))).toBeNull();
    expect(sungStretch(hear((b) => (b % 16 < 4 ? 0.3 : 0)))).toBeNull();
  });

  test('a loop without a voice is found before or after a place that sings', () => {
    // An intro of 32 beats, then the song starts to sing: jump back from there.
    expect(introPlace(hear((b) => (b >= 32 ? 0.3 : 0)))).toEqual({ from: 32, gap: 0 });
    // It sings from the first beat and has its break later: jump ahead.
    expect(introPlace(hear((b) => (range(32, 48)(b) ? 0 : 0.3)))).toEqual({ from: 0, gap: 32 });
    expect(introPlace(hear(() => 0.3))).toBeNull();
  });
});
