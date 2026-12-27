import { Judge } from '@/judge/judge';
import { GigRun, GIGS } from '@/lessons/gigs';
import { Hands, type Manner, type Script } from '@/lessons/hands';
import { SONGS } from '@/pack/songs';
import { expect } from 'vitest';
import { makeBench } from '../unit/bench';
import { chance, settle, wobbly } from './rig';

export type NightBot = (h: Hands, run: GigRun) => Script;

export interface Night { run: GigRun; seconds: number; hands: Hands }

/** A whole gig on the silent engine. */
export async function playGig(id: string, bot: NightBot, manner: Manner = wobbly(6, 5), seed = 11): Promise<Night> {
  const bench = makeBench();
  const judge = new Judge(bench.engine);
  const run = new GigRun({ ...bench, judge }, GIGS.find((g) => g.id === id)!, { random: chance(seed) });
  await run.begin();
  const hands = new Hands(run, (h) => bot(h, run), manner);
  let look = 0, seconds = 0;
  const limit = run.minutes * 60 + 200;
  for (; seconds < limit && !run.result; seconds += 0.005) {
    bench.sim.advance(0.005);
    bench.desk.tick();
    if ((look += 0.005) >= 0.0249) { look = 0; judge.tick(); run.tick(); await settle(); }
    hands.tick();
  }
  run.end();
  return { run, seconds, hands };
}

const story = ({ run, seconds, hands }: Night): string => `after ${seconds.toFixed(0)} s: ${run.log.tracks.size} songs, ${run.log.transitions.length} mixes, average ${run.log.average.toFixed(0)}, gaps ${run.log.gaps.length}, clips ${run.log.clips.length}, techniques ${[...run.log.techniques].join(' ')}, caption ${hands.caption}, ${run.result?.code ?? 'no result'}: ${run.result?.text ?? ''}`;
export function expectNight(night: Night, code: string): void { expect(night.run.result?.code, story(night)).toBe(code); }

/** Songs four beats to the bar, one after the other, for as long as the night lasts. */
export function* crate(random: () => number, { only, from = 0 }: { only?: number; from?: number } = {}): Generator<string, string, void> {
  const all = SONGS.filter((s) => s.beatsPerBar === 4 && s.quieter === 0 && s.bpm >= from).map((s) => s.slug).slice(0, only);
  for (let i = Math.floor(random() * all.length); ; i++) yield all[i % all.length]!;
}

/** The first song of the night. */
export function* opening(h: Hands, song: string): Script { yield* h.load(0, song); yield* h.move('crossfader', 0, 0.3); yield* h.press('1.play'); yield* h.wait_(2); }
