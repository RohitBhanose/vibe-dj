import { beforeAll, describe, expect, test } from 'vitest';
import { DeckCore, type DeckAction } from '@/audio/deck-core';
import { Stretcher } from '@/audio/stretch';
import createStretch, { type StretchModule } from '@/audio/vendor/signalsmith-core';

const SR = 44100;
let module: StretchModule;
beforeAll(async () => { module = await createStretch(); });

const tone = (seconds: number): Float32Array =>
  Float32Array.from({ length: seconds * SR }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 100 * i) / SR));

/** Plays a tone at 5% faster with key lock and fires actions at times. Returns the largest sample step after each action. */
function steps(actions: [number, DeckAction][], seconds: number): { size: number; at: number } {
  const core = new DeckCore(SR);
  core.setStretcher(new Stretcher(module, SR));
  let seq = 0;
  const data = tone(20);
  core.post({ type: 'load', parts: [{ stem: 'mix', channels: [data] }], length: data.length, seq: ++seq });
  core.post({ type: 'rate', value: 1.05, seq: ++seq });
  for (const [at, action] of actions) core.post({ ...action, at, seq: ++seq });
  const out: [Float32Array, Float32Array] = [new Float32Array(128), new Float32Array(128)];
  let previous = 0, size = 0, at = 0;
  for (let i = 0; i < seconds * SR; i += 128) {
    core.process(out, 128, i / SR);
    for (let k = 0; k < 128; k++) {
      const d = Math.abs(out[0][k]! - previous);
      if (d > size) { size = d; at = (i + k) / SR; }
      previous = out[0][k]!;
    }
  }
  return { size, at };
}

describe('deck core with key lock', () => {
  const cases: [string, [number, DeckAction][]][] = [
    ['start and warm-up', [[0.1, { type: 'play', position: 1000 }]]],
    ['pause while stretched', [[0.1, { type: 'play', position: 1000 }], [1, { type: 'pause' }]]],
    ['seek while stretched', [[0.1, { type: 'play', position: 1000 }], [1, { type: 'seek', position: 100000.3 }]]],
    ['two seeks close together', [[0.1, { type: 'play', position: 1000 }], [1, { type: 'seek', position: 100000.3 }], [1.003, { type: 'seek', position: 50000.7 }]]],
    ['long loop', [[0.1, { type: 'play', position: 1000 }], [1, { type: 'loop', start: 44000, end: 66123, slip: false }]]],
    ['long loop then a very short one', [[0.1, { type: 'play', position: 1000 }], [1, { type: 'loop', start: 44000, end: 66123, slip: false }], [2, { type: 'loop', start: 44000, end: 49000, slip: false }], [2.6, { type: 'loopOff', back: false }]]],
    ['key lock switched off and on', [[0.1, { type: 'play', position: 1000 }], [1, { type: 'keyLock', on: false }], [1.5, { type: 'keyLock', on: true }]]],
    ['scratch and release', [[0.1, { type: 'play', position: 1000 }], [1, { type: 'scratch', velocity: -1 }], [1.4, { type: 'scratchEnd' }]]],
    ['nudge through normal speed', [[0.1, { type: 'play', position: 1000 }], [1, { type: 'bend', value: 1 / 1.05 - 1 }], [1.5, { type: 'bend', value: 0 }]]],
    ['brake', [[0.1, { type: 'play', position: 1000 }], [1, { type: 'brake' }]]],
  ];
  test.each(cases)('%s has no click', (_name, actions) => {
    const { size, at } = steps(actions, 3);
    expect(size, `at ${at.toFixed(4)} s`).toBeLessThan(0.02);
  });
});

describe('deck core, commands that wait for their time', () => {
  const start = (): DeckCore => {
    const core = new DeckCore(SR);
    core.post({ type: 'load', parts: [{ stem: 'mix', channels: [tone(5)] }], length: 5 * SR, seq: 1 });
    return core;
  };
  const go = (core: DeckCore, from: number, to: number): void => { for (let t = from; t < to; t += 128 / SR) core.process(null, 128, t); };

  test('a pause that comes before the start it follows wins, and so does a cue set after it', () => {
    const core = start();
    core.post({ type: 'play', position: 1000, at: 0.012, seq: 2 });
    core.post({ type: 'pause', position: 1000, seq: 3 });
    core.post({ type: 'seek', position: 9000, seq: 4 });
    go(core, 0, 0.1);
    expect(core.report(0.1)).toMatchObject({ playing: false, position: 9000, seq: 4 });
  });
  test('the last of two starts counts, and a jump before it still happens', () => {
    const core = start();
    core.post({ type: 'play', position: 1000, at: 0.5, seq: 2 });
    core.post({ type: 'play', position: 40000, at: 0.1, seq: 3 });
    core.post({ type: 'seek', position: 80000, at: 0.3, seq: 4 });
    go(core, 0, 0.2);
    expect(core.report(0.2).position).toBeCloseTo(40000 + 0.1 * SR, -3);
    go(core, 0.2 + 1e-9, 1);
    expect(core.report(1).position).toBeCloseTo(80000 + 0.7 * SR, -3);
  });
});
