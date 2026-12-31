import { FULL_LEVEL } from '@/desk/gear';
import type { Progress, Settings } from '@/shared/model';
import { SKILLS, type Stars, type StarLevel } from '@/shared/types';
import { BEDROOM } from './bedroom';
import { CLUB } from './club';
import { GIGS, type Gig } from './gigs';
import { EARS } from './ears';
import { LOOPS } from './loops';
import { MIXER } from './mixer';
import { PARTS } from './parts';
import { PREP_DRILLS } from './prep';
import { SAVES_DRILLS } from './saves';
import { SCRATCH } from './scratch';
import type { Drill } from './types';
import { YOURS } from './yours';

export const DRILLS: Drill[] = [...BEDROOM, ...MIXER, ...EARS, ...LOOPS, ...CLUB, ...PARTS, ...SCRATCH, ...PREP_DRILLS, ...YOURS, ...SAVES_DRILLS];
export { GIGS };

export interface LevelInfo { n: number; title: string; line: string; note?: string }
export const LEVELS: LevelInfo[] = [
  { n: 1, title: 'First sound', line: 'Play, cue and hand over' },
  { n: 2, title: 'Count the beat', line: 'The one, bars and phrases' },
  { n: 3, title: 'First blend', line: 'Two songs at once, with Sync' },
  { n: 4, title: 'Own the mixer', line: 'Levels, bass and filter' },
  { n: 5, title: 'Ears only', line: 'Beatmatching without Sync' },
  { n: 6, title: 'Loops and cues', line: 'Bend a song to your plan' },
  { n: 7, title: 'Transitions', line: 'Six ways out of a song' },
  { n: 8, title: 'Stems and pads', line: 'Take songs apart live' },
  { n: 9, title: 'Scratch', line: 'Your hand on the record', note: 'The first two drills complete the level. The rest are a side quest, best played with a real jog wheel.' },
  { n: 10, title: 'Library prep', line: 'Get your own songs ready' },
  { n: 11, title: 'Make it yours', line: 'Your own pads and keys' },
  { n: 12, title: 'Set and saves', line: 'Your set list and rescues' },
];

export interface StageInfo { n: number; title: string; venue: 'bedroom' | 'party' | 'club' | 'festival'; levels: number[] }
export const STAGES: StageInfo[] = [
  { n: 1, title: 'Bedroom', venue: 'bedroom', levels: [1, 2, 3] },
  { n: 2, title: 'House party', venue: 'party', levels: [4, 5, 6] },
  { n: 3, title: 'Club', venue: 'club', levels: [7, 8, 9] },
  { n: 4, title: 'Headliner', venue: 'festival', levels: [10, 11, 12] },
];

type Open = Pick<Settings, 'openAll'>;

export const drillsOf = (level: number): Drill[] => DRILLS.filter((d) => d.level === level);
export const drillById = (id: string): Drill | undefined => DRILLS.find((d) => d.id === id);
export const starsOf = (progress: Progress, id: string): Stars => progress.drills[id]?.stars ?? 0;
export const gigOf = (stage: number): Gig | undefined => GIGS.find((g) => g.stage === stage);
export const gigPassed = (progress: Progress, stage: number): boolean => { const gig = gigOf(stage); return gig !== undefined && progress.gigs[gig.id]?.passed === true; };
export const stageOf = (level: number): StageInfo => STAGES.find((s) => s.levels.includes(level))!;

/** Two stars in every drill that counts. */
export const levelComplete = (progress: Progress, level: number): boolean => { const needed = drillsOf(level).filter((d) => !d.optional); return needed.length > 0 && needed.every((d) => starsOf(progress, d.id) >= 2); };

export const stageOpen = (progress: Progress, settings: Open, stage: number): boolean => settings.openAll || stage === 1 || gigPassed(progress, stage - 1);

export function levelOpen(progress: Progress, settings: Open, level: number): boolean {
  if (settings.openAll || level === 1) return true;
  const stage = stageOf(level);
  return stageOpen(progress, settings, stage.n) && (level === stage.levels[0] || levelComplete(progress, level - 1));
}

export const gigOpen = (progress: Progress, settings: Open, stage: number): boolean =>
  settings.openAll || (stageOpen(progress, settings, stage) && stageOf(STAGES[stage - 1]!.levels[0]!).levels.every((l) => levelComplete(progress, l)));

/** The controls the player has in free play. */
export function deskLevel(progress: Progress, settings: Open): number {
  if (settings.openAll) return FULL_LEVEL;
  return LEVELS.reduce((top, l) => (levelOpen(progress, settings, l.n) ? l.n : top), 1);
}

export type NextUp = { kind: 'drill'; drill: Drill; stars: StarLevel } | { kind: 'gig'; gig: Gig } | { kind: 'done' };

/** What to do next: the open level once through with help, then once more without, then the gig. */
export function nextUp(progress: Progress): NextUp {
  for (const stage of STAGES) {
    for (const level of stage.levels) {
      const left = drillsOf(level).filter((d) => !d.optional && starsOf(progress, d.id) < 2);
      if (left.length === 0) continue;
      const lowest = Math.min(...left.map((d) => starsOf(progress, d.id)));
      const drill = left.find((d) => starsOf(progress, d.id) === lowest)!;
      return { kind: 'drill', drill, stars: (lowest + 1) as StarLevel };
    }
    const gig = gigOf(stage.n);
    if (gig && !progress.gigs[gig.id]?.passed) return { kind: 'gig', gig };
  }
  return { kind: 'done' };
}

/** Progress after a try. Stars never go down. */
export function recordTry(progress: Progress, id: string, stars: StarLevel, passed: boolean, at: number): Progress {
  const old = progress.drills[id] ?? { stars: 0 as Stars, tries: 0, lastPlayed: 0 };
  return { ...(passed ? practised(progress, at) : progress), drills: { ...progress.drills, [id]: { stars: passed ? (Math.max(old.stars, stars) as Stars) : old.stars, tries: old.tries + 1, lastPlayed: at } } };
}

export function recordGig(progress: Progress, id: string, passed: boolean, score: number, recordingId: string | null, at: number): Progress {
  const old = progress.gigs[id];
  // A later night never takes a pass away. The best score stays with its recording.
  const better = !old || (passed && !old.passed) || (passed === old.passed && score >= old.score);
  return { ...practised(progress, at), gigs: { ...progress.gigs, [id]: better ? { passed, score, recordingId, at } : old } };
}

// ---- sessions

export const dayOf = (time: number): string => { const d = new Date(time); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const WEEK_GOAL = 4;

/** A day counts for the week once the player has passed a drill, played a gig or finished a session. */
export function practised(progress: Progress, at: number): Progress {
  const day = dayOf(at);
  return progress.sessions.includes(day) ? progress : { ...progress, sessions: [...progress.sessions, day] };
}

/** Days with practice in the week of `now`, Monday first. */
export function weekOf(progress: Progress, now: number): boolean[] {
  const today = new Date(now);
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => progress.sessions.includes(dayOf(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i, 12).getTime())));
}

export type SessionStep = { kind: 'drill'; id: string; stars: StarLevel; role: 'warm-up' | 'new' } | { kind: 'gig'; id: string } | { kind: 'free'; minutes: number } | { kind: 'replay' };

/** About 25 minutes: two warm-ups on what is weakest, the next new thing, free play, and a look back. */
export function planSession(progress: Progress): SessionStep[] {
  const played = DRILLS.filter((d) => starsOf(progress, d.id) > 0);
  // Weak skills first, unmeasured ones in the middle. Among equals, whatever the player has not touched for longest.
  const rank = (d: Drill): number => Math.min(...d.skills.map((k) => progress.skills[k] ?? 60));
  const next = nextUp(progress);
  const warm = played.filter((d) => next.kind !== 'drill' || d.id !== next.drill.id)
    .sort((a, b) => rank(a) - rank(b) || progress.drills[a.id]!.lastPlayed - progress.drills[b.id]!.lastPlayed);
  const chosen: Drill[] = [];
  for (const d of warm) if (chosen.length < 2 && !chosen.some((c) => c.skills[0] === d.skills[0])) chosen.push(d);
  for (const d of warm) if (chosen.length < 2 && !chosen.includes(d)) chosen.push(d);
  return [
    ...chosen.map((d): SessionStep => ({ kind: 'drill', id: d.id, stars: Math.min(3, Math.max(1, starsOf(progress, d.id))) as StarLevel, role: 'warm-up' })),
    ...(next.kind === 'drill' ? [{ kind: 'drill', id: next.drill.id, stars: next.stars, role: 'new' } as const] : next.kind === 'gig' ? [{ kind: 'gig', id: next.gig.id } as const] : []),
    { kind: 'free', minutes: 5 }, { kind: 'replay' },
  ];
}

export const weakest = (progress: Progress): (typeof SKILLS)[number] | null => {
  const known = SKILLS.filter((s) => progress.skills[s] !== null).sort((a, b) => progress.skills[a]! - progress.skills[b]!);
  return known[0] ?? null;
};
