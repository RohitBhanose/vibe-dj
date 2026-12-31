import { MixLog } from '@/judge/mix-log';
import { Coach, SKILL_NAMES, TECHNIQUE_NAMES } from '@/judge/coach';
import { inSeconds } from '@/shared/music';
import { GIG, MIX } from '@/shared/tuning';
import type { Gear } from '@/desk/gear';
import type { Skill, Technique } from '@/shared/types';
import { Chaos } from './chaos';
import { Scene, skillsAt, type Booth } from './scene';

export interface RuleState { ok: boolean; now: string }
export interface Rule {
  code: string;
  text: string;
  /** How many different songs it takes. */
  songs?: number;
  /** Where it stands during the night. */
  state(run: GigRun): RuleState;
  /** Said when the night ends and the rule was not met. */
  missed(run: GigRun): string;
}

export interface Gig {
  id: string;
  stage: number;
  /** The desk the player plays it on. */
  level: number;
  title: string;
  minutes: number;
  brief: string;
  hide?: Gear[];
  /** Things go wrong during this night. */
  faults?: boolean;
  rules: Rule[];
}

const songs = (atLeast: number): Rule => ({
  code: 'too few songs', text: `Play ${atLeast} songs, ${MIX.trackSeconds} s each or more`, songs: atLeast,
  state: ({ log }) => ({ ok: log.tracks.size >= atLeast, now: `${log.tracks.size} of ${atLeast}` }),
  missed: ({ log }) => `${log.tracks.size === 0 ? 'No song' : log.tracks.size === 1 ? 'Only one song' : `Only ${log.tracks.size} songs`} played for ${MIX.trackSeconds} seconds or more. This night needs at least ${atLeast}.`,
});
const gaps = (most: number): Rule => ({
  code: 'silence', text: most === 0 ? 'No silence at all' : 'One silence at most',
  state: ({ log }) => ({ ok: log.gaps.length <= most, now: log.gaps.length === 0 ? 'None' : String(log.gaps.length) }),
  missed: ({ log }) => `The room went silent ${log.gaps.length === 1 ? 'once' : `${log.gaps.length} times`}. ${most === 0 ? 'Tonight allows none.' : 'Tonight allows one.'} Have the next song running before you let go.`,
});
const average = (points: number): Rule => ({
  code: 'low score', text: `Average ${points} points per mix`,
  state: ({ log }) => ({ ok: log.average >= points, now: log.transitions.length === 0 ? 'No mix yet' : String(Math.round(log.average)) }),
  missed: ({ log }) => `Your mixes averaged ${Math.round(log.average)} points and the night needs ${points}. The replay shows which ones pulled it down.`,
});

/** The mean of one skill over the whole night. */
const skill = (name: Skill, points: number): Rule => ({
  code: name, text: `${SKILL_NAMES[name]} of ${points} on average`,
  state: ({ log }) => { const value = log.skill(name); return { ok: value !== null && value >= points, now: value === null ? 'No mix yet' : String(Math.round(value)) }; },
  missed: ({ log }) => {
    const value = log.skill(name);
    return value === null ? 'There was no mix to measure. Bring two songs together at least once.' : `${SKILL_NAMES[name]} came to ${Math.round(value)} and tonight needs ${points}. ${SKILL_ADVICE[name]}`;
  },
});
const techniques = (atLeast: number): Rule => ({
  code: 'too few techniques', text: `Use ${atLeast} different techniques`,
  state: ({ log }) => ({ ok: log.techniques.size >= atLeast, now: `${log.techniques.size} of ${atLeast}` }),
  missed: ({ log }) => `${log.techniques.size === 1 ? 'Every mix was the same move' : `You used ${log.techniques.size} techniques`}, and tonight asks for ${atLeast}. Mix it up: ${[...ALL_TECHNIQUES].filter((t) => !log.techniques.has(t)).slice(0, 3).map((t) => TECHNIQUE_NAMES[t].toLowerCase()).join(', ')}.`,
});
const ALL_TECHNIQUES: Technique[] = ['echo out', 'bass swap', 'cut', 'backspin', 'filter fade', 'loop out', 'stem swap', 'tempo ride', 'blend'];
const mashups = (atLeast: number): Rule => ({
  code: 'no mashup', text: atLeast === 1 ? 'One live mashup' : `${atLeast} live mashups`,
  state: ({ log }) => ({ ok: log.mashups >= atLeast, now: log.mashups === 0 ? 'Not yet' : String(log.mashups) }),
  missed: () => 'Nobody heard a mashup tonight. Lay the voice of one song over the beat of the other for four bars, with the Stems pads.',
});
const clips = (most: number): Rule => ({
  code: 'too loud', text: `Clipping ${most} times at most`,
  state: ({ log }) => ({ ok: log.bursts <= most, now: log.bursts === 0 ? 'Never' : String(log.bursts) }),
  missed: ({ log }) => `The sound broke up ${log.bursts} times. Keep the master meter out of the red while both songs play: less Gain, or one bassline at a time.`,
});
const byHand = (part: number): Rule => ({
  code: 'too much Sync', text: part === 0.5 ? 'Half of the mixes without Sync' : `${Math.round(part * 100)}% of the mixes without Sync`,
  state: ({ log }) => {
    const all = log.transitions.length;
    const own = log.transitions.filter((t) => !t.sync).length;
    return { ok: all > 0 && own >= all * part, now: all === 0 ? 'No mix yet' : `${own} of ${all}` };
  },
  missed: ({ log }) => `Sync did ${log.transitions.filter((t) => t.sync).length} of your ${log.transitions.length} mixes. Tonight at least half of them are yours alone.`,
});
const faults = (atLeast: number): Rule => ({
  code: 'faults not saved', text: `Survive ${atLeast} surprises`,
  state: ({ chaos }) => ({ ok: (chaos?.saved ?? 0) >= atLeast, now: `${chaos?.saved ?? 0} of ${atLeast}` }),
  missed: ({ chaos }) => `You put ${chaos?.saved === 1 ? 'one fault' : `${chaos?.saved ?? 0} faults`} right, and tonight asks for ${atLeast}. When something sounds wrong, look for what has moved.`,
});
const SKILL_ADVICE: Record<Skill, string> = {
  beatmatch: 'Line the kicks up in your right ear before the room hears them.', tempo: 'Take longer over the tempo slider before you start the blend.',
  phrasing: 'Start new songs when a phrase begins.', bass: 'One bassline at a time.', loudness: 'Set Gain while only you can hear the song.', flow: 'Keep the music going.',
};

export const GIGS: Gig[] = [
  {
    id: 'gig-1', stage: 1, level: 3, title: 'Bedroom session', minutes: 10,
    brief: 'Friends on the bed, phone lamp on the ceiling. Ten minutes of music without letting it drop.',
    rules: [songs(4), gaps(1), average(55)],
  },
  {
    id: 'gig-2', stage: 2, level: 6, title: 'House party', minutes: 15, hide: ['sync'],
    brief: 'The sofa is against the wall and the kitchen is full. Fifteen minutes without Sync: your ears keep it together.',
    rules: [songs(5), skill('beatmatch', 60), skill('loudness', 60)],
  },
  {
    id: 'gig-3', stage: 3, level: 9, title: 'Club night', minutes: 30,
    brief: 'Concrete, one red lamp, and people who came for the music. Thirty minutes, and they want to hear more than one trick.',
    rules: [songs(8), techniques(4), mashups(1), average(65)],
  },
  {
    id: 'gig-4', stage: 4, level: 12, title: 'Headliner', minutes: 60, faults: true,
    brief: 'Your name is the biggest on the poster. One hour, recorded from the first beat, and not everything will go to plan.',
    rules: [songs(10), gaps(0), clips(3), byHand(0.5), techniques(6), faults(3)],
  },
];
export const gigRules = { songs, gaps, average, skill, techniques, mashups, clips, byHand, faults };

/** A night in front of people: the player plays what they like for a fixed time, then the rules are read. */
export class GigRun extends Scene {
  readonly log: MixLog;
  readonly minutes: number;
  /** What goes wrong tonight, on the nights when something does. */
  chaos: Chaos | null = null;
  private readonly coach = new Coach((gear) => this.desk.can(gear));

  constructor(booth: Booth, readonly gig: Gig, options: { random?: () => number; minutes?: number } = {}) {
    super(booth, options.random);
    this.minutes = options.minutes ?? gig.minutes;
    this.log = new MixLog(booth.engine, booth.judge, booth.library, this.coach);
    this.log.onNote = (t) => { this.say(t.sentence, t.score >= 60 ? 'good' : 'warn'); };
  }

  begin(): Promise<void> {
    const { desk, judge, gig, engine } = this;
    desk.clear();
    desk.setGear(gig.level, gig.hide ?? []);
    engine.setCrossfader(0);
    judge.reset();
    judge.skills = skillsAt(gig.level);
    this.needSongs(Math.max(...gig.rules.map((r) => r.songs ?? 0)));
    this.offs.push(judge.on('gap', ({ seconds }) => this.say(`${seconds.toFixed(1)} seconds of silence. Some people left the floor.`, 'warn')));
    if (gig.faults) {
      const mark = (kind: 'good' | 'bad' | 'info', title: string, detail: string): void => { this.log.moments.push({ time: engine.now(), kind, title, detail }); };
      this.chaos = new Chaos(this.booth, {
        strike: (f) => mark('info', 'Fault', f.what),
        hint: (f) => this.say(f.what, 'warn'),
        saved: (f, seconds) => { this.say(`Saved after ${inSeconds(seconds)}. The floor noticed nothing.`, 'good'); mark('good', 'Saved', f.what); },
        lost: (f) => { this.say(`${f.what} The sound engineer has put it right.`, 'warn'); mark('bad', 'Fault not found', f.what); },
      }, this.random, GIG.faultPause);
    }
    this.ready = true;
    this.say(`Load your first song on deck 1. The night starts with the first beat.${this.library.filledUp ? ` ${this.library.filledUp}` : ''}`);
    return Promise.resolve();
  }

  override end(): void { super.end(); this.chaos?.end(); this.log.end(); }

  /** Seconds since the first beat. */
  get elapsed(): number { return this.log.startedAt === null ? 0 : this.engine.now() - this.log.startedAt; }
  get remaining(): number { return Math.max(0, this.minutes * 60 - this.elapsed); }

  tick(): void {
    if (!this.ready || this.over || this.result) return;
    this.log.tick();
    if (this.log.startedAt === null) return;
    this.chaos?.tick();
    if (this.judge.silence() >= GIG.emptySeconds) {
      this.log.gaps.push({ from: this.engine.now() - this.judge.silence(), seconds: this.judge.silence() });
      this.finish({ passed: false, code: 'empty floor', text: 'Half a minute without music, and the room went home. Keep the next song loaded, always.' });
      return;
    }
    if (this.remaining > 0) return;
    if (this.judge.running && this.elapsed < this.minutes * 60 + GIG.overtimeSeconds) return;
    const missed = this.gig.rules.find((r) => !r.state(this).ok);
    this.finish(missed ? { passed: false, code: missed.code, text: missed.missed(this) } : { passed: true, code: 'passed', text: `${this.log.tracks.size} songs, ${this.log.transitions.length} mixes, ${Math.round(this.log.average)} points on average.` });
  }
}
