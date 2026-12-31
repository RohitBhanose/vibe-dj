import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { dayOf, deskLevel, DRILLS, drillsOf, gigOpen, levelComplete, levelOpen, LEVELS, nextUp, planSession, recordGig, recordTry, weekOf } from '@/lessons/curriculum';
import { gearText } from '@/desk/gear';
import { NEW_PROGRESS, type Progress } from '@/shared/model';
import type { StarLevel } from '@/shared/types';
import { makeBench } from './bench';

const closed = { openAll: false }, open = { openAll: true };
const pass = (p: Progress, level: number, stars: StarLevel): Progress => drillsOf(level).filter((d) => !d.optional).reduce((q, d) => recordTry(q, d.id, stars, true, 1000), p);

describe('unlocking', () => {
  test('only level 1 is open at first, and "Open every level" opens all', () => {
    expect(LEVELS.filter((l) => levelOpen(NEW_PROGRESS, closed, l.n)).map((l) => l.n)).toEqual([1]);
    expect(LEVELS.every((l) => levelOpen(NEW_PROGRESS, open, l.n))).toBe(true);
    expect(deskLevel(NEW_PROGRESS, closed)).toBe(1); expect(deskLevel(NEW_PROGRESS, open)).toBe(12);
  });
  test('two stars in every drill open the next level, one star does not', () => {
    expect(levelOpen(pass(NEW_PROGRESS, 1, 1), closed, 2)).toBe(false);
    expect(levelOpen(pass(NEW_PROGRESS, 1, 2), closed, 2)).toBe(true);
    expect(levelComplete(recordTry(NEW_PROGRESS, '1.1', 3, true, 0), 1)).toBe(false);
  });
  test('the gig opens after its three levels, and the next stage only after the gig', () => {
    let p = pass(pass(NEW_PROGRESS, 1, 2), 2, 2);
    expect(gigOpen(p, closed, 1)).toBe(false);
    p = pass(p, 3, 2);
    expect(gigOpen(p, closed, 1)).toBe(true); expect(levelOpen(p, closed, 4)).toBe(false);
    expect(levelOpen(recordGig(p, 'gig-1', false, 40, null, 1), closed, 4)).toBe(false);
    expect(levelOpen(recordGig(p, 'gig-1', true, 70, null, 1), closed, 4)).toBe(true);
  });
  test('stars and passes are never taken away', () => {
    let p = recordTry(NEW_PROGRESS, '1.1', 3, true, 1); p = recordTry(p, '1.1', 1, true, 2); p = recordTry(p, '1.1', 2, false, 3);
    expect(p.drills['1.1']).toEqual({ stars: 3, tries: 3, lastPlayed: 3 });
    let g = recordGig(p, 'gig-1', true, 60, 'a', 1); g = recordGig(g, 'gig-1', false, 90, 'b', 2);
    expect(g.gigs['gig-1']).toMatchObject({ passed: true, recordingId: 'a' });
    expect(recordGig(g, 'gig-1', true, 80, 'c', 3).gigs['gig-1']).toMatchObject({ score: 80, recordingId: 'c' });
  });
  test('the way through: a level with help, again without, then the gig', () => {
    expect(nextUp(NEW_PROGRESS)).toMatchObject({ kind: 'drill', drill: { id: '1.1' }, stars: 1 });
    expect(nextUp(recordTry(NEW_PROGRESS, '1.1', 1, true, 0))).toMatchObject({ drill: { id: '1.2' }, stars: 1 });
    expect(nextUp(pass(NEW_PROGRESS, 1, 1))).toMatchObject({ drill: { id: '1.1' }, stars: 2 });
    expect(nextUp(pass(pass(pass(NEW_PROGRESS, 1, 2), 2, 2), 3, 2))).toMatchObject({ kind: 'gig', gig: { id: 'gig-1' } });
  });
});

describe('new gear', () => {
  const { controls } = makeBench();
  test('a new level says by name what joins the desk', () => {
    expect(gearText(2)).toBe('the waveforms, the beat counter, the first hot cue and a repair for the beat of your own songs');
    expect(gearText(5)).toBe('PFL, the output switch, the preview volume, the tempo slider, the tempo range, Nudge, the jog wheel and Key lock');
    for (const { n } of LEVELS) { const text = gearText(n); expect(text.length).toBeGreaterThan(5); expect(text).not.toMatch(/, The |undefined/); }
  });
  test('and every one of these levels has something on the desk that glows', () => {
    expect(controls.joining(2)).toEqual(expect.arrayContaining(['waves', '1.counter', '2.counter', '1.pad1']));
    for (const { n } of LEVELS) expect(controls.joining(n).length).toBeGreaterThan(1);
  });
});

describe('sessions', () => {
  test('two warm-ups on the weakest skills, the next new drill, free play and a replay', () => {
    const p = { ...pass(NEW_PROGRESS, 1, 1), skills: { ...NEW_PROGRESS.skills, flow: 20 } };
    const plan = planSession(p);
    expect(plan.map((s) => s.kind)).toEqual(['drill', 'drill', 'drill', 'free', 'replay']);
    expect(plan[2]).toMatchObject({ id: '1.1', role: 'new', stars: 2 }); expect(plan.slice(0, 2)).not.toContainEqual(expect.objectContaining({ id: '1.1' }));
    expect(planSession(NEW_PROGRESS).map((s) => s.kind)).toEqual(['drill', 'free', 'replay']);
  });
  test('a weak skill pulls its drills to the front', () => {
    const p = pass(pass(NEW_PROGRESS, 1, 2), 2, 2);
    const weak = { ...p, skills: { ...p.skills, phrasing: 10, flow: 95 } };
    const first = planSession(weak)[0]!;
    expect(first.kind === 'drill' && DRILLS.find((d) => d.id === first.id)!.skills).toContain('phrasing');
  });
  test('the week starts on Monday and counts days, not losses', () => {
    const sunday = new Date(2026, 0, 4, 12).getTime(), monday = new Date(2026, 0, 5, 12).getTime();
    const p = { ...NEW_PROGRESS, sessions: [dayOf(sunday), dayOf(monday)] };
    expect(weekOf(p, monday)).toEqual([true, false, false, false, false, false, false]);
    expect(weekOf(p, sunday)).toEqual([false, false, false, false, false, false, true]);
  });
  test('an evening of drills or a gig counts for the week, a failed try alone does not', () => {
    const tuesday = new Date(2026, 0, 6, 20).getTime();
    const days = (p: Progress): number => weekOf(p, tuesday).filter(Boolean).length;
    expect(days(recordTry(NEW_PROGRESS, '1.1', 1, false, tuesday))).toBe(0);
    const passed = recordTry(NEW_PROGRESS, '1.1', 1, true, tuesday);
    expect(days(passed)).toBe(1);
    expect(recordTry(passed, '1.2', 1, true, tuesday + 1000).sessions).toHaveLength(1);
    expect(days(recordGig(NEW_PROGRESS, 'gig-1', false, 40, null, tuesday))).toBe(1);
  });
});

describe('every drill is complete', () => {
  test.each(DRILLS.map((d) => [d.id, d] as const))('%s has a reason of 25 words, steps with highlights and an aim', (_id, d) => {
    expect(d.why.split(/\s+/).length).toBeLessThanOrEqual(25);
    expect(d.steps.length).toBeGreaterThan(0);
    for (const step of d.steps) { expect(step.text.split(/\s+/).length).toBeLessThanOrEqual(40); expect(step.on?.length ?? 0).toBeGreaterThan(0); }
    for (const stars of [1, 2, 3] as const) expect(d.aim(stars).length).toBeGreaterThan(10);
    if (d.technique) expect(d.demo).toBeDefined();
  });
  test('the first explanation is under 60 words before he does something', () => {
    expect(DRILLS.map((d) => [d.id, `${d.why} ${d.aim(1)} ${d.steps[0]!.text}`.split(/\s+/).length] as const).filter(([, words]) => words > 60)).toEqual([]);
  });
  // What Split really does is measured in `A5 Split puts the room in the left ear and the preview in the right`.
  test('no text sends the next song to the wrong ear', () => {
    const files = ['lessons', 'ui', 'judge', 'desk'].flatMap((folder) => readdirSync(`src/${folder}`).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/${folder}/${f}`));
    const said = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((line) => line.match(/[^'"`,.;:?]*\b(left|right) ears?\b[^'"`,.;:?]*/gi) ?? []).map((words) => words.trim()));
    expect(said.length).toBeGreaterThan(7);
    expect(said.filter((words) => /left ear/i.test(words) && !/\broom\b/i.test(words))).toEqual([]);
    expect(said.filter((words) => /right ear/i.test(words) && /\b(puts the room|hears the room|the room in)\b/i.test(words))).toEqual([]);
  });
  test('ids are unique and follow their level', () => {
    expect(new Set(DRILLS.map((d) => d.id)).size).toBe(DRILLS.length);
    for (const d of DRILLS) expect(d.id.startsWith(`${d.level}.`)).toBe(true);
  });
});
