import { expect, test } from './lab';

const STEP_LIMIT = 0.05;

test('A1 two decks at different tempos start in sync within 1 ms', async ({ lab }) => {
  for (const [bpmA, bpmB] of [[100, 107], [124, 118], [88, 174]] as const) {
    const r = await lab('sync', { bpmA, bpmB });
    expect(r.compared).toBeGreaterThan(20);
    expect(r.worstMs).toBeLessThan(1);
  }
});

test('A1 sync holds within 1 ms for five minutes', async ({ lab }) => {
  const r = await lab('sync', { bpmA: 100, bpmB: 107, seconds: 304 });
  expect(r.compared).toBeGreaterThan(480);
  expect(r.worstMs).toBeLessThan(1);
});

test('A1 sync pressed while both decks play pulls the beat into phase', async ({ lab }) => {
  expect((await lab('syncWhilePlaying')).worstMs).toBeLessThan(1);
});

test('A1 with key lock the ideal position stays locked and the sound stays within 8 ms', async ({ lab }) => {
  const r = await lab('sync', { bpmA: 100, bpmB: 107, keyLock: true });
  expect(Math.abs(r.idealMs!)).toBeLessThan(0.05);
  expect(r.worstMs).toBeLessThan(8);
  expect(Math.abs(r.meanMs)).toBeLessThan(2);
});

test('a loop keeps time for 200 repeats', async ({ lab }) => {
  const r = await lab('longLoop');
  expect(Math.abs(r.heard - r.expected)).toBeLessThanOrEqual(1);
  expect(r.heard).toBeGreaterThan(195);
  expect(r.worstMs).toBeLessThan(0.5);
});

for (const percent of [8, -8]) {
  test(`A2 key lock at ${percent}% moves pitch under 10 cents and beats under 8 ms`, async ({ lab }) => {
    const r = await lab('keyLock', { percent });
    expect(Math.abs(r.cents)).toBeLessThan(10);
    expect(r.beats).toBeGreaterThan(15);
    expect(r.worstMs).toBeLessThan(8);
  });
}

for (const keyLock of [false, true]) {
  test(`A3 no clicks on any control, key lock ${keyLock ? 'on' : 'off'}`, async ({ lab }) => {
    const r = await lab('noClicks', { keyLock });
    expect(r.sounded).toBeGreaterThan(0.05);
    expect(r.size, `largest step at ${r.at.toFixed(3)} s near ${r.near.join(', ')}`).toBeLessThan(STEP_LIMIT);
    expect(r.stopped).toBe(true);
  });
}

test('A4 slip returns to where the track would have been', async ({ lab }) => {
  const r = await lab('slip');
  expect(r.beats).toBeGreaterThan(5);
  expect(r.worstMs).toBeLessThan(1);
});

test('A6 echo and reverb outlast a closed fader', async ({ lab }) => {
  const none = await lab('tail', { effect: 'none' });
  expect(none.after).toBeLessThan(-90);
  for (const effect of ['echo', 'reverb'] as const) {
    const r = await lab('tail', { effect });
    expect(r.after, effect).toBeGreaterThan(-45);
    expect(r.end, effect).toBeLessThan(r.after - 10);
  }
});

test('Echo Out cuts the dry sound, leaves the tail and stops the deck', async ({ lab }) => {
  const r = await lab('echoOut');
  expect(r.after).toBeGreaterThan(-35);
  expect(r.after).toBeLessThan(r.before - 1);
  expect(r.end).toBeLessThan(r.after - 20);
  expect(r.stopped).toBe(true);
});

test('the Cut effect gates on the beat and the flanger colours the sound', async ({ lab }) => {
  const gate = await lab('gate');
  expect(gate.open).toBeGreaterThan(-20);
  expect(gate.shut).toBeLessThan(-60);
  expect((await lab('flanger')).change).toBeGreaterThan(6);
});

test('EQ: flat at centre, +9 dB at full right, a true kill on the low band', async ({ lab }) => {
  const flat = await lab('response', { frequencies: [40, 100, 230, 700, 3200, 9000] });
  for (const [f, level] of Object.entries(flat)) expect(Math.abs(level), `${f} Hz`).toBeLessThan(0.6);
  const boosted = await lab('response', { knobs: { low: 1, mid: 1, high: 1 } });
  for (const f of [60, 1000, 8000]) expect(boosted[f]).toBeCloseTo(9, 0);
  expect((await lab('response', { knobs: { low: 0 } }))[60]).toBeLessThan(-40);
  // The middle of the mid band: the geometric mean of the two crossover points.
  expect((await lab('response', { knobs: { mid: 0 }, frequencies: [858] }))[858]).toBeLessThan(-40);
  expect((await lab('response', { knobs: { high: 0 } }))[8000]).toBeLessThan(-40);
  const lowKill = await lab('response', { knobs: { low: 0 } });
  expect(Math.abs(lowKill[8000]!)).toBeLessThan(0.6);
});

test('gain: 0 dB at centre, +12 dB at full right, silence at full left', async ({ lab }) => {
  expect((await lab('response', { knobs: { gain: 1 }, frequencies: [1000] }))[1000]).toBeCloseTo(12, 0);
  expect((await lab('response', { knobs: { gain: 0 }, frequencies: [1000] }))[1000]).toBeLessThan(-90);
});

test('filter: off at centre, low-pass to the left, high-pass to the right', async ({ lab }) => {
  const frequencies = [60, 400, 2000, 9000];
  const centre = await lab('response', { knobs: { filter: 0.505 }, frequencies });
  for (const f of frequencies) expect(Math.abs(centre[f]!)).toBeLessThan(0.7);
  const left = await lab('response', { knobs: { filter: 0 }, frequencies });
  expect(left[60]).toBeGreaterThan(-4);
  expect(left[2000]).toBeLessThan(-40);
  const right = await lab('response', { knobs: { filter: 1 }, frequencies });
  expect(right[60]).toBeLessThan(-60);
  expect(right[9000]).toBeGreaterThan(-4);
});

test('A5 Split puts the room in the left ear and the preview in the right', async ({ lab }) => {
  const r = await lab('output', { mode: 'split' });
  expect(r.roomLeft).toBeGreaterThan(-20);
  expect(r.previewRight).toBeGreaterThan(-20);
  expect(r.roomRight).toBeLessThan(-80);
  expect(r.previewLeft).toBeLessThan(-80);
});

test('A5 Speakers and Two outputs play the room in stereo and keep the preview out of it', async ({ lab }) => {
  for (const mode of ['speakers', 'two'] as const) {
    const r = await lab('output', { mode });
    expect(r.roomLeft).toBeGreaterThan(-20);
    expect(r.roomRight).toBeGreaterThan(-20);
    expect(Math.max(r.previewLeft, r.previewRight)).toBeLessThan(-80);
  }
});

test('the master keeps 2 dB of headroom, counts clips once a second, and the limiter stops them', async ({ lab }) => {
  const one = await lab('headroom');
  expect(one.peakDb).toBeCloseTo(-2, 0);
  expect(one.clips).toBe(0);
  const hot = await lab('clipping');
  expect(hot.clips).toBeGreaterThanOrEqual(4);
  expect(hot.clips).toBeLessThanOrEqual(5);
  const limited = await lab('clipping', { limiter: true });
  expect(limited.clips).toBe(0);
  expect(limited.peak).toBeLessThan(1);
});

test('the sandbox keeps the room playing and gives everything back afterwards', async ({ lab }) => {
  const r = await lab('sandbox');
  expect(r.roomDuring).toBeGreaterThan(-20);
  expect(r.newInRoom).toBeLessThan(-70);
  expect(r.newInPreview).toBeGreaterThan(-25);
  expect(r.roomAfter).toBeGreaterThan(-20);
  expect(r.crossfader).toBe(0);
  expect(r.position).toBeGreaterThan(8.8);
  expect(r.step.size).toBeLessThan(STEP_LIMIT);
});

test('the grid agrees with what is heard', async ({ lab }) => {
  expect((await lab('gridAgreesWithSound')).worstMs).toBeLessThan(0.5);
});
