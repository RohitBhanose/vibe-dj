import { expect } from 'vitest';
import { Judge } from '@/judge/judge';
import { Hands, type Manner, type Script } from '@/lessons/hands';
import { DRILLS } from '@/lessons/curriculum';
import type { Voice } from '@/lessons/voice';
import type { Result } from '@/lessons/scene';
import { Stage } from '@/lessons/stage';
import type { Settings } from '@/shared/model';
import type { StarLevel, Track } from '@/shared/types';
import { makeBench } from '../unit/bench';

type Bench = ReturnType<typeof makeBench>;
export type Bot = (h: Hands, s: Stage) => Script;

/** Repeatable chance, so that a bot plays the same way every time. */
export function chance(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Hands with a human wobble: most presses land within `ms` of the beat. */
export function wobbly(ms: number, seed = 7): Manner {
  const random = chance(seed);
  return { reach: 0.15, error: () => { const normal = Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random()); return Math.max(-2.2, Math.min(2.2, normal)) * (ms / 1000); } };
}

export const GOOD = (seed: number): Manner => wobbly(7, seed);

export const settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

export interface Outcome { result: Result | null; stage: Stage; seconds: number; hands: Hands }

/** Plays one drill on the silent engine, much faster than real time. */
export async function playDrill(id: string, stars: StarLevel, bot?: Bot, manner: Manner = GOOD(stars), options: { limit?: number; own?: Track[]; settings?: Partial<Settings>; prepare?: (bench: Bench) => void; seed?: number; showing?: boolean; look?: (stage: Stage) => void; voices?: ReadonlyMap<string, Voice> } = {}): Promise<Outcome> {
  const drill = DRILLS.find((d) => d.id === id)!;
  const script = bot ?? drill.demo?.bind(drill);
  if (!script) throw new Error(`Drill ${id} has no demo, so it needs a bot of its own`);
  const bench = makeBench(options.own ?? [], options.voices);
  bench.desk.change(options.settings ?? {});
  options.prepare?.(bench);
  const judge = new Judge(bench.engine);
  const stage = new Stage({ ...bench, judge }, drill, stars, chance(options.seed ?? 100 + stars));
  stage.showing = options.showing ?? false;
  const begun = stage.begin();
  await settle(); await begun;
  if (stage.problem) throw new Error(stage.problem);
  const hands = new Hands(stage, (h) => script(h, stage), manner);
  let look = 0, seconds = 0;
  const limit = options.limit ?? 900;
  for (; seconds < limit && !stage.result; seconds += 0.005) {
    bench.sim.advance(0.005);
    bench.desk.tick();
    if ((look += 0.005) >= 0.0249) { look = 0; judge.tick(); stage.tick(); await settle(); options.look?.(stage); }
    hands.tick();
    if (hands.done && doneFor(hands, seconds) > 12) break;
  }
  stage.end();
  return { result: stage.result, stage, seconds, hands };
}

const finished = new WeakMap<Hands, number>();
/** How long the hands have been still. */
function doneFor(hands: Hands, now: number): number { const at = finished.get(hands) ?? now; finished.set(hands, at); return now - at; }

export function expectPass({ result, stage, seconds, hands }: Outcome): void {
  expect(result, `no result after ${seconds.toFixed(0)} s, step ${stage.step}, done ${stage.count} of ${stage.goal}, misses ${stage.misses}, last line: ${stage.line?.text ?? ''}, caption: ${hands.caption}`).not.toBeNull();
  expect(result, result!.text).toMatchObject({ passed: true });
}
export function expectFail({ result, stage, seconds, hands }: Outcome, code: string): void {
  expect(result, `no result after ${seconds.toFixed(0)} s, done ${stage.count}, misses ${stage.misses}, last line: ${stage.line?.text ?? ''}, caption: ${hands.caption}`).not.toBeNull();
  expect(result).toMatchObject({ passed: false, code });
}
