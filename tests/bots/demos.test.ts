import { describe, expect, test } from 'vitest';
import { DRILLS } from '@/lessons/curriculum';
import { scoresToLearn } from '@/judge/judge';
import { DECKS, other, type Skill, type StarLevel } from '@/shared/types';
import { SHOWING } from '@/lessons/hands';
import { wiggle } from '@/lessons/scratch';
import { expectPass, playDrill, type Bot } from './rig';

const shown = DRILLS.filter((d) => d.demo);

describe('D4 "Watch me"', () => {
  test('every technique drill has a demonstration, and every other drill that does not need his own songs', () => {
    expect(DRILLS.filter((d) => d.technique && !d.demo).map((d) => d.id)).toEqual([]);
    expect(DRILLS.filter((d) => !d.demo).map((d) => d.id)).toEqual(['10.4']);
  });
  // The same hands with the same exact timing that he sees on the desk, with something to read at every moment of it.
  test.each(shown.flatMap((d) => ([1, 2, 3] as StarLevel[]).map((stars) => [d.id, stars] as const)))('%s at %i stars is shown so well that it would pass', async (id, stars) => {
    const played = await playDrill(id, stars, undefined, SHOWING, { showing: true });
    expectPass(played);
    expect(played.hands.caption.length).toBeGreaterThan(5);
  });

  test.each(DRILLS.filter((d) => d.demo).map((d) => d.id))('%s never lights a button that would stop the song the room hears, nor a pad that does something else', async (id) => {
    const wrong = new Set<string>();
    await playDrill(id, 1, undefined, SHOWING, { showing: true, look: (s) => {
      const { decks } = s.engine;
      const step = s.drill.steps[Math.min(s.step, s.drill.steps.length - 1)]!;
      const lit = typeof step.on === 'function' ? step.on(s) : step.on ?? [];
      // These levels work on the Stems, Sampler and Custom pages. On the first page the same pads set hot cues.
      if (s.drill.level === 8 || s.drill.level === 11) for (const d of DECKS) if (s.desk.padPage[d] === 'hotcues' && lit.some((id) => id.startsWith(`${d + 1}.pad`) && id !== `${d + 1}.padpage`)) wrong.add(`${step.text} lights a pad of the wrong page`);
      if (!decks[s.room].playing || !decks[other(s.room)].track || s.result) return;
      for (const name of ['play', 'cue', 'load', 'stop']) if (lit.includes(`${s.room + 1}.${name}`)) wrong.add(`${step.text} lights ${s.room + 1}.${name}`);
    } });
    expect([...wrong]).toEqual([]);
  });

  test.each(DRILLS.filter((d) => d.demo).map((d) => d.id))('%s played well never pulls a skill bar down', async (id) => {
    const learnt: Partial<Record<Skill, number[]>> = {};
    let watched = false;
    expectPass(await playDrill(id, 1, undefined, SHOWING, { showing: true, look: (s) => {
      if (watched) return;
      watched = true;
      s.judge.on('transition', (t) => { if (s.mixes) for (const [skill, score] of Object.entries(scoresToLearn(t, s.drill.skills))) if (score !== null) (learnt[skill as Skill] ??= []).push(score); });
    } }));
    for (const [skill, scores] of Object.entries(learnt)) expect(scores.reduce((a, b) => a + b, 0) / scores.length, `${skill}: ${scores.map(Math.round).join(', ')}`).toBeGreaterThan(55);
  });

  test('a try that did not count is shown once more, and never more than twice', async () => {
    const slip = (tries: number): Bot => function* (h, s) {
      let made = 0;
      yield* h.rounds(s, function* () {
        made++;
        const until = h.engine.now() + (5.5 * 60) / h.engine.bpm(0)!;
        // A computer that was busy with something else: the arm hardly moves.
        const turns = made <= tries ? 1 : 4;
        yield* h.scratch(1, () => (h.engine.now() > until ? null : wiggle(h, turns, 0.8)));
        yield* h.beats(0, 3);
      });
      h.say(`${made} tries`);
    };
    const once = await playDrill('9.2', 1, slip(1), SHOWING, { showing: true });
    expectPass(once);
    const never = await playDrill('9.2', 1, slip(9), SHOWING, { showing: true });
    expect(never.result?.passed ?? false).toBe(false);
    expect(never.hands.caption).toBe('3 tries');
  });
});
