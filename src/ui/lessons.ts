import { drillById, GIGS, nextUp, planSession, recordGig, recordTry, starsOf, practised, type SessionStep } from '@/lessons/curriculum';
import { GigRun, type Gig } from '@/lessons/gigs';
import { Hands } from '@/lessons/hands';
import type { Scene } from '@/lessons/scene';
import { Stage } from '@/lessons/stage';
import type { Drill } from '@/lessons/types';
import type { DeckSongs } from '@/shared/model';
import { DEMO } from '@/shared/tuning';
import { DECKS, SKILLS, type DeckId, type StarLevel } from '@/shared/types';
import { scoresToLearn, updateSkills, type Transition } from '@/judge/judge';
import type { App } from './app';

const LAST_GIG = GIGS[GIGS.length - 1]!.id;
export type Phase = 'brief' | 'running' | 'demo' | 'done';
export interface Session { steps: SessionStep[]; at: number }

/** Runs drills, demos, gigs and sessions in the real app, and writes down what the player reached. */
export class Lessons {
  drill: Drill | null = null;
  stars: StarLevel = 1;
  phase: Phase = 'brief';
  stage: Stage | null = null;
  gig: GigRun | null = null;
  hands: Hands | null = null;
  session: Session | null = null;
  /** Set when a new level opened with the last result. */
  opened: number | null = null;
  shown = false;
  private handsTimer: ReturnType<typeof setInterval> | null = null;
  /** What the hands were last seen doing, and since when. */
  private handsSign = '';
  private handsSince = 0;

  constructor(private readonly app: App) {
    app.judge.on('transition', (t) => this.learn(t));
    app.engine.on('load', ({ deck, track }) => { if (this.choosing) this.choose(deck, track.id); });
  }

  /** Before the start, a song the player puts on a deck is their choice for the drills. */
  get choosing(): boolean { return this.phase === 'brief' && this.app.view.name === 'drill' && this.drill !== null && !this.drill.library && !this.drill.practice?.all; }

  /** This song plays the first part of its deck from now on, until the player puts another one there or takes it off with null. */
  choose(deck: DeckId, id: string | null): void {
    const { app } = this;
    const deckSongs: DeckSongs = [...app.settings.deckSongs];
    if (id === null) app.desk.takeOff(deck);
    if (deckSongs[deck] === id) return;
    deckSongs[deck] = id;
    void app.saveSettings({ deckSongs });
  }

  get scene(): Scene | null { return this.gig ?? this.stage; }

  /** The skill bars follow every mix the player plays themselves. */
  private learn(t: Transition): void {
    if (this.stage && (this.phase === 'demo' || !this.stage.mixes)) return;
    const scores = scoresToLearn(t, this.stage ? this.stage.drill.skills : null);
    if (SKILLS.every((s) => scores[s] === null)) return;
    const { progress } = this.app;
    this.app.saveProgress({ ...progress, skills: updateSkills(progress.skills, scores) });
  }

  // ---- drills

  open(id: string, stars?: StarLevel): void {
    const drill = drillById(id);
    if (!drill) return;
    this.stop();
    this.drill = drill;
    this.stars = stars ?? (Math.min(3, starsOf(this.app.progress, id) + 1) as StarLevel);
    this.phase = 'brief';
    this.shown = false;
    this.app.show({ name: 'drill' });
    this.layOut();
  }

  private layOut(): void {
    const { drill, stars, app } = this;
    if (!drill) return;
    app.desk.clear();
    this.allSongs();
    app.desk.notice = null;
    app.desk.setGear(drill.level, drill.hide?.(stars) ?? []);
    if (!this.choosing) return;
    for (const deck of DECKS) { const id = app.settings.deckSongs[deck]; if (id !== null && app.library.get(id)) void app.desk.load(deck, id, { fresh: true }); }
  }

  /** A list or a search from before would hide songs, and most drills do not show the way back to all of them. */
  private allSongs(): void { this.app.desk.browse({ list: null, search: '' }); }

  setStars(stars: StarLevel): void { if (this.phase === 'running' || this.phase === 'demo') return; this.stars = stars; this.phase = 'brief'; this.stop(); this.layOut(); this.app.changed(); }

  async start(demo = false): Promise<void> {
    const { drill, app } = this;
    if (!drill) return;
    this.stop();
    this.opened = null;
    this.phase = demo ? 'demo' : 'running';
    const stage = new Stage(app.booth, drill, this.stars);
    stage.showing = demo;
    this.stage = stage;
    stage.subscribe(() => { app.changed(); app.desk.changed(); });
    app.onTap = (stamp) => stage.tap(app.heardAt(stamp));
    app.changed();
    await app.ctx.resume();
    await stage.begin();
    if (this.stage !== stage || !demo || stage.problem) return;
    this.hands = new Hands(stage, (h) => drill.demo!(h, stage));
    this.handsTimer = setInterval(() => this.playHands(), 5);
    app.changed();
  }

  private playHands(): void {
    const { hands } = this;
    if (!hands || this.app.desk.fix) return;
    try { hands.tick(); } catch (error) { console.error(error); this.endDemo(); return; }
    // A demo that got nowhere must never leave the player watching a still hand.
    const now = this.app.engine.now();
    const sign = `${hands.at} ${hands.pressed} ${hands.caption} ${hands.done}`;
    if (sign !== this.handsSign) { this.handsSign = sign; this.handsSince = now; }
    if (!this.stage?.result && now - this.handsSince > (hands.done ? DEMO.settle : DEMO.stuck)) this.endDemo();
  }

  /** Back to the start of the drill, now for the player. */
  endDemo(): void {
    this.stop();
    this.phase = 'brief';
    this.shown = true;
    this.layOut();
    this.app.changed();
  }

  /** A drill that waits because a beat is being put right. It begins again afterwards. */
  get standing(): boolean { return this.stage !== null && (this.phase === 'running' || this.phase === 'demo'); }

  tick(): void {
    if (this.app.desk.fix) return;
    this.gig?.tick();
    this.stage?.tick();
    const { app } = this;
    if (this.gig?.result && this.phase === 'running') { this.phase = 'done'; void this.closeGig(this.gig); return; }
    const result = this.stage?.result;
    if (!result || !this.drill) return;
    if (this.phase === 'demo') {
      // Let the last move ring out before the desk is cleared for the player.
      if (this.hands && !this.hands.done) return;
      this.phase = 'done';
      setTimeout(() => { if (this.stage?.result === result) this.endDemo(); }, 1200);
      return;
    }
    if (this.phase !== 'running') return;
    this.phase = 'done';
    app.onTap = null;
    const before = nextUp(app.progress);
    const progress = recordTry(app.progress, this.drill.id, this.stars, result.passed, Date.now());
    app.saveProgress(progress);
    const after = nextUp(progress);
    if (before.kind === 'drill' && ((after.kind === 'drill' && after.drill.level > before.drill.level) || after.kind === 'gig')) this.opened = after.kind === 'gig' ? 0 : after.drill.level;
    app.changed();
  }

  // ---- gigs

  async openGig(gig: Gig, minutes?: number): Promise<void> {
    const { app } = this;
    this.stop();
    this.drill = null;
    this.phase = 'running';
    this.allSongs();
    app.desk.notice = null;
    const run = new GigRun(app.booth, gig, { minutes });
    this.gig = run;
    run.subscribe(() => app.changed());
    app.show({ name: 'gig' });
    await app.ctx.resume();
    await run.begin();
    await app.startMix(`${gig.title}, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`, gig.id, run.log);
    app.changed();
  }

  private async closeGig(run: GigRun): Promise<void> {
    const { app } = this;
    // The night counts even when the disk had no room for it.
    const saved = await app.endMix(true).catch(() => null);
    const score = Math.round(run.log.average);
    app.saveProgress(recordGig(app.progress, run.gig.id, run.result!.passed, score, saved?.id ?? null, Date.now()));
    const end = { id: run.gig.id, passed: run.result!.passed, text: run.result!.text, rules: run.gig.rules.map((r) => ({ text: r.text, ...r.state(run) })) };
    const graduates = end.passed && run.gig.id === LAST_GIG && !app.progress.graduated;
    if (graduates) { app.saveProgress({ ...app.progress, graduated: true }); app.show({ name: 'graduation', gig: end }); } else app.show({ name: 'replay', id: saved?.id ?? '', gig: end });
    this.stop();
    app.fadeOut();
    this.nextStep(true);
  }

  // ---- sessions

  startSession(): void { this.session = { steps: planSession(this.app.progress), at: 0 }; this.playStep(); }
  stopSession(): void { this.session = null; this.app.changed(); }
  get step(): SessionStep | null { return this.session?.steps[this.session.at] ?? null; }

  playStep(): void {
    const { step, app } = this;
    if (!step) { this.session = null; app.home(); return; }
    if (step.kind === 'drill') this.open(step.id, step.stars);
    else if (step.kind === 'gig') { const gig = this.gigById(step.id); if (gig) void this.openGig(gig); } else if (step.kind === 'free') void app.openDesk('free', step.minutes);
    else {
      // The look back needs something to look at. Without a mix the session simply ends here.
      const last = app.lastMix;
      this.finishSession();
      if (last) app.show({ name: 'replay', id: last }); else app.home();
    }
  }

  /** Go on after a step is done. After a gig its replay is on screen, and the player goes on from there. */
  nextStep(stay = false): void {
    if (!this.session) return;
    this.session.at++;
    if (stay) this.app.changed(); else this.playStep();
  }

  private finishSession(): void {
    const { app } = this;
    this.session = null;
    app.saveProgress(practised(app.progress, Date.now()));
  }

  /** End whatever runs. The desk stays as it is. */
  stop(): void {
    if (this.handsTimer) clearInterval(this.handsTimer);
    this.handsTimer = null;
    this.hands = null;
    this.stage?.end();
    this.stage = null;
    this.gig?.end();
    this.gig = null;
    this.app.onTap = null;
  }

  leave(): void { this.stop(); this.drill = null; this.phase = 'brief'; }

  gigById(id: string): Gig | undefined { return GIGS.find((g) => g.id === id); }

  /** What the big button offers once a drill is over. */
  next(): { label: string; go: () => void } {
    if (this.session) {
      const step = this.session.steps[this.session.at + 1];
      const label = !step ? 'Finish the session' : step.kind === 'drill' ? `Next: ${drillById(step.id)!.title}` : step.kind === 'free' ? `Next: ${step.minutes} minutes of free play` : step.kind === 'gig' ? 'Next: the gig' : 'Next: look back';
      return { label, go: () => this.nextStep() };
    }
    const up = nextUp(this.app.progress);
    if (up.kind === 'drill') return { label: `Next: ${up.drill.title}${up.drill.id === this.drill?.id ? `, ${up.stars} stars` : ''}`, go: () => this.open(up.drill.id, up.stars) };
    return { label: 'To the map', go: () => this.app.home() };
  }
}
