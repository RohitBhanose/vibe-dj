import { describe, expect, test } from 'vitest';
import { medianOffset } from '@/lessons/calibrate';

const clicks = Array.from({ length: 16 }, (_, i) => 10 + i * 0.6);

describe('tap calibration', () => {
  test('finds a constant delay in seconds', () => expect(medianOffset(clicks, clicks.map((c) => c + 0.043), 0.6)).toBeCloseTo(0.043, 6));
  test('two wild taps do not move it', () => {
    const taps = clicks.map((c, i) => c + (i === 3 ? 0.25 : i === 9 ? -0.2 : 0.03));
    expect(medianOffset(clicks, taps, 0.6)).toBeCloseTo(0.03, 6);
  });
  test('a tap ahead of the click counts as early', () => expect(medianOffset(clicks, clicks.map((c) => c - 0.02), 0.6)).toBeCloseTo(-0.02, 6));
});
