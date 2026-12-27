import { beforeEach, describe, expect, test } from 'vitest';
import { Judge } from '@/judge/judge';
import { Chaos, FAULTS, type Fault, type FaultName } from '@/lessons/chaos';
import { CHAOS } from '@/shared/tuning';
import { makeBench } from './bench';

const wait = async (): Promise<void> => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

/** Deck 1 plays in front of the room, deck 2 is ready. */
async function night(pause: [number, number] = [5, 5]) {
  const bench = makeBench();
  const judge = new Judge(bench.engine);
  const events: [string, FaultName][] = [];
  const chaos = new Chaos({ ...bench, judge }, { strike: (f) => events.push(['strike', f.name]), saved: (f) => events.push(['saved', f.name]), lost: (f) => events.push(['lost', f.name]) }, () => 0.4, pause);
  await bench.load(0, 'practice-front-row-baraat');
  await bench.load(1, 'practice-glass-garden');
  bench.engine.setCrossfader(0);
  bench.engine.play(0);
  const go = async (seconds: number): Promise<void> => { for (let t = 0; t < seconds; t += 0.05) { bench.run(0.05); judge.tick(); chaos.tick(); await wait(); } };
  await go(1);
  return { ...bench, judge, chaos, events, go };
}

/** What a hand does to put each fault right. */
const REPAIR: Record<FaultName, (n: Awaited<ReturnType<typeof night>>, f: Fault) => void | Promise<unknown>> = {
  tempo: ({ controls, engine }) => controls.get('1.pitch').set(0.5 + (engine.decks[0].pitch - 5) / 16),
  bass: ({ controls }) => controls.get('1.low').set(0.5),
  filter: ({ controls }) => controls.get('1.filter').set(0.5),
  eject: ({ load }) => load(1, 'practice-last-local'),
  loop: ({ controls }) => controls.get('1.loop').down(),
  echo: ({ controls }) => controls.get('1.fx-echo').down(),
  preview: ({ controls }) => controls.get('preview').set(0.8),
  'wrong song': ({ load }) => load(1, 'practice-glass-garden'),
};

let n: Awaited<ReturnType<typeof night>>;
beforeEach(async () => { n = await night(); });

describe.each(FAULTS)('fault: %s', (name) => {
  test('strikes, is noticed as broken, and is survived by the control that repairs it', async () => {
    const fault = n.chaos.strike(name)!;
    await n.go(2.5);
    expect(n.chaos.current?.name).toBe(name);
    expect(fault.what.length).toBeGreaterThan(10);
    for (const id of fault.fix) if (id !== 'tracks') expect(n.controls.visible(id), id).toBe(true);
    await REPAIR[name](n, fault);
    await n.go(0.2);
    expect(n.events).toEqual([['strike', name], ['saved', name]]);
    expect(n.chaos.saved).toBe(1);
  });
  test('counts as lost after eight bars, and the desk is put right', async () => {
    const fault = n.chaos.strike(name)!;
    const seconds = fault.until - fault.at;
    expect(seconds).toBeCloseTo((CHAOS.bars * 4 * 60) / 120, 1);
    await n.go(seconds - 1);
    expect(n.chaos.lost).toBe(0);
    await n.go(1.3);
    expect(n.chaos.lost).toBe(1);
    await wait();
    expect(fault.fixed()).toBe(true);
  });
});

test('faults come by themselves while music plays, and not twice in a row', async () => {
  const run = await night([2, 4]);
  await run.go(150);
  const struck = run.events.filter(([what]) => what === 'strike').map(([, name]) => name);
  expect(struck.length).toBeGreaterThan(6);
  struck.forEach((name, i) => { if (i > 0) expect(name).not.toBe(struck[i - 1]); });
});
test('nothing breaks while the room is quiet', async () => { n.engine.pause(0); await n.go(30); expect(n.events).toEqual([]); });
test('a control he does not have yet never breaks', async () => {
  const run = await night([1, 2]);
  run.desk.setGear(4);
  await run.go(120);
  const names = new Set(run.events.map(([, name]) => name));
  for (const later of ['tempo', 'loop', 'echo', 'preview'] as const) expect(names.has(later)).toBe(false);
  expect(names.size).toBeGreaterThan(1);
});
