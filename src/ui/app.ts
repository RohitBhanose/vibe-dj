import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import { AudioGraph } from '@/audio/graph';
import { Engine } from '@/audio/engine';
import type { MeterReading } from '@/audio/backend';
import { Controls } from '@/desk/controls';
import { Desk } from '@/desk/desk';
import { Library } from '@/desk/library';
import { frames } from '@/desk/frame';
import { FULL_LEVEL } from '@/desk/gear';
import { Loader } from '@/desk/loader';
import { StemQueue } from '@/desk/stem-queue';
import { Coach } from '@/judge/coach';
import { Judge } from '@/judge/judge';
import { MixLog } from '@/judge/mix-log';
import { Chaos } from '@/lessons/chaos';
import { deskLevel, gigPassed } from '@/lessons/curriculum';
import { skillsAt, type Booth } from '@/lessons/scene';
import type { Pair } from '@/pairs/match';
import { Pairs } from '@/pairs/session';
import { makeSample } from '@/pack/samples';
import { inSeconds } from '@/shared/music';
import { NEW_PROGRESS, type BootData, type Progress, type Recording, type Settings, type VibeBridge } from '@/shared/model';
import { DECKS, type DeckId, type Waveform } from '@/shared/types';
import { Outputs } from './outputs';
import { Lessons } from './lessons';
import { MidiLink } from './midi-link';
import { Recorder } from './recorder';

declare global { interface Window { vibe: VibeBridge } }

export interface GigEnd { id: string; passed: boolean; text: string; rules: { text: string; ok: boolean; now: string }[] }
export type View =
  | { name: 'home' } | { name: 'drill' } | { name: 'gig' } | { name: 'desk'; mode: 'free' | 'full' }
  | { name: 'replay'; id: string; gig?: GigEnd } | { name: 'recordings' } | { name: 'pairs' } | { name: 'settings'; at?: SettingsPage } | { name: 'help'; at?: HelpPage }
  | { name: 'graduation'; gig?: GigEnd };
export type SettingsPage = 'sound' | 'music' | 'sampler' | 'keys' | 'midi' | 'data';
export type HelpPage = 'words' | 'desk' | 'keys' | 'commands' | 'moving';

const today = (): string => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

/** The name of the innermost folder that holds all of these files. */
export function folderOf(paths: string[]): string | null {
  const folders = paths.map((p) => p.split(/[\\/]/).slice(0, -1));
  const first = folders[0] ?? [];
  let same = 0;
  while (same < first.length && folders.every((f) => f[same] === first[same])) same++;
  return first[same - 1]?.replace(/:$/, '') || null;
}

/** Everything that lives as long as the window: sound, desk, collection and the player's progress. */
export class App {
  readonly controls: Controls;
  readonly waves: [Waveform | null, Waveform | null] = [null, null];
  meter: MeterReading = { peaks: [0, 0, 0], rms: [0, 0, 0], clip: false, time: 0 };
  version = 0;
  private readonly listeners = new Set<() => void>();
  readonly ticks = new Set<() => void>();
  readonly stems: StemQueue;
  readonly recorder: Recorder;
  readonly outputs: Outputs;
  readonly midi: MidiLink;
  readonly pairs: Pairs;
  importing = false;
  /** Keyboard shortcuts only act while the desk is on screen. */
  deskOpen = false;
  /** Set while Space taps along, with the time of the key event. */
  onTap: ((timeStamp: number) => void) | null = null;
  private mic: MediaStream | null = null;
  readonly frames = frames;
  view: View = { name: 'home' };
  readonly judge: Judge;
  readonly booth: Booth;
  readonly lessons: Lessons;
  /** The mix that is being remembered and recorded, on the desk or in a gig. */
  mix: MixLog | null = null;
  /** The last recording with at least one transition in it. */
  lastMix: string | null = null;
  /** Audio time at which free play in a session ends. */
  freeUntil: number | null = null;
  /** Random faults while the player mixes on their own, once Gig 2 is behind them. */
  chaos: Chaos | null = null;
  private keepMix = false;
  private readonly coach = new Coach((gear) => this.desk.can(gear));
  private saving: ReturnType<typeof setTimeout> | null = null;

  private constructor(
    readonly bridge: VibeBridge, readonly ctx: AudioContext, readonly graph: AudioGraph, readonly engine: Engine,
    readonly library: Library, readonly loader: Loader, readonly desk: Desk, readonly boot: BootData, public progress: Progress,
  ) {
    this.controls = new Controls(desk);
    this.stems = new StemQueue(library, loader, desk, { cancel: () => bridge.call('cancelSeparation'), pause: (on) => bridge.call('pauseSeparation', on) });
    this.recorder = new Recorder(bridge, graph);
    this.outputs = new Outputs(ctx, graph);
    this.midi = new MidiLink(this.controls, desk);
    // A controller the player has taught before works from the first second. Nobody else is asked for anything.
    if (desk.settings.midi.length > 0) void this.midi.connect();
    this.pairs = new Pairs(bridge, library, () => this.settings.youtubeKey !== '');
    this.judge = new Judge(engine);
    this.booth = { desk, engine, controls: this.controls, library, judge: this.judge };
    this.lessons = new Lessons(this);
    desk.host = { record: (on) => { void this.record(on); }, microphone: (on) => { void this.useMicrophone(on); }, save: (settings) => this.keep(settings), split: (id) => this.stems.ask(id), lag: () => this.latency };
    // The hands of a demo know the time of the desk. A person knows what arrives at the ear.
    engine.lag = () => (this.lessons.phase === 'demo' ? 0 : this.latency);
    engine.on('letgo', ({ deck }) => desk.tell(`The beat changes here, so Sync let go of deck ${deck + 1}. Press it again once both songs have settled.`, 'warn'));
    engine.on('meter', (reading) => { this.meter = reading; });
    engine.on('load', ({ deck, track }) => {
      this.waves[deck] = null;
      void library.waveform(track).then((wave) => { if (engine.decks[deck].track?.id === track.id) this.waves[deck] = wave; });
    });
    engine.on('eject', ({ deck }) => { this.waves[deck] = null; });
    setInterval(() => this.tick(), 1000 / 40);
  }

  static async start(bridge: VibeBridge): Promise<App> {
    const boot = await bridge.call('boot');
    const ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' });
    const graph = await AudioGraph.create(ctx);
    const engine = new Engine(graph);
    const loader = new Loader(bridge);
    const library = new Library(bridge, loader, boot);
    const { settings } = boot;
    const desk = new Desk(engine, library, loader, settings);
    const app = new App(bridge, ctx, graph, engine, library, loader, desk, boot, boot.progress);
    engine.setOutput(settings.output);
    engine.setCurve(settings.curve);
    engine.setMaster(settings.masterLevel);
    engine.setPreviewLevel(settings.previewLevel);
    graph.limiter(settings.limiter);
    void app.outputs.apply(settings).then((problem) => { if (problem) desk.tell(problem, 'warn'); });
    app.outputs.watch(() => app.settings, (text, tone) => { desk.tell(text, tone); app.changed(); });
    void app.loadSamples();
    void loader.refreshStems().then(() => app.changed());
    if (boot.recovered) desk.tell(boot.recovered, 'warn');
    return app;
  }

  private repairing = false;
  private tick(): void {
    this.desk.tick();
    // Nobody judges what is played while a beat is being put right.
    if (this.desk.fix) this.repairing = true;
    else {
      if (this.repairing) { this.repairing = false; this.judge.reset(); }
      this.judge.tick();
    }
    this.lessons.tick();
    if (this.view.name === 'desk') { this.mix?.tick(); this.chaos?.tick(); }
    this.desk.grid?.tick();
    this.keepLevels();
    if (this.freeUntil !== null && this.engine.now() >= this.freeUntil && !this.judge.running) { this.freeUntil = null; void this.leaveDesk().then(() => this.lessons.nextStep()); }
    for (const tick of this.ticks) tick();
  }

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  changed(): void { this.version++; for (const l of this.listeners) l(); }

  get settings(): Settings { return this.desk.settings; }

  async saveSettings(change: Partial<Settings>): Promise<void> {
    if (change.output) this.engine.setOutput(change.output);
    if (change.curve) this.engine.setCurve(change.curve);
    if (change.limiter !== undefined) this.graph.limiter(change.limiter);
    this.desk.change(change);
    this.changed();
    await this.keeping;
    if (change.samples) await this.loadSamples();
  }

  private keeping: Promise<unknown> = Promise.resolve();
  private routed = '';
  /** Every change of the settings ends up here, also those made with a button on the desk. */
  private keep(settings: Settings): void {
    this.keeping = this.bridge.call('saveSettings', settings);
    const route = `${settings.output} ${settings.mainDevice} ${settings.previewDevice}`;
    if (route === this.routed) return;
    this.routed = route;
    void this.outputs.apply(settings).then((problem) => { if (problem) this.desk.tell(problem, 'warn'); this.changed(); });
  }

  /** Master and Preview stand where the player left them, also tomorrow. Written once they have been still for a second. */
  private keepLevels(): void {
    const { engine, settings } = this;
    const [masterLevel, previewLevel] = [engine.master, engine.previewLevel];
    if (this.chaos?.current || this.lessons.scene || (masterLevel === settings.masterLevel && previewLevel === settings.previewLevel)) { this.levelsAt = null; return; }
    if (this.levelsAt?.[0] !== masterLevel || this.levelsAt[1] !== previewLevel) { this.levelsAt = [masterLevel, previewLevel, engine.now()]; return; }
    if (engine.now() - this.levelsAt[2] > 1) { this.levelsAt = null; this.desk.change({ masterLevel, previewLevel }); }
  }
  private levelsAt: [number, number, number] | null = null;

  /** Back to the first evening. Songs, cues, lists, recordings and settings stay, and a full copy is made first. */
  async resetProgress(): Promise<void> {
    if (this.saving) { clearTimeout(this.saving); this.saving = null; }
    await this.bridge.call('resetProgress');
    this.lessons.session = null;
    this.progress = structuredClone(NEW_PROGRESS);
    this.changed();
  }

  saveProgress(progress: Progress): void {
    this.progress = progress;
    this.changed();
    // Skill bars move after every mix, so writes are gathered for a moment.
    this.saving ??= setTimeout(() => { this.saving = null; void this.bridge.call('saveProgress', this.progress); }, 150);
  }

  /** What the player heard when they pressed a key: the audio clock then, minus the way to their ears. */
  heardAt(timeStamp: number): number { return this.engine.now() - (performance.now() - timeStamp) / 1000 - this.latency; }
  get latencyKey(): string { return this.outputs.onDefault ? 'default' : this.settings.mainDevice; }
  /** Seconds between the audio clock and the player's ear, measured by tapping or else as Windows reports it. */
  get latency(): number { const ms = this.settings.latency[this.latencyKey]; return ms !== undefined ? ms / 1000 : Math.max(this.ctx.outputLatency || 0, this.ctx.baseLatency || 0); }

  /** The eight sampler sounds: ours, or the player's own files where they chose one. */
  async loadSamples(): Promise<void> {
    for (let slot = 0; slot < 8; slot++) {
      const path = this.settings.samples[slot] ?? null;
      let buffer: AudioBuffer | null = null;
      if (path) {
        try {
          const response = await fetch(`/sample/${slot}?${encodeURIComponent(path)}`);
          if (response.ok) buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
        } catch { buffer = null; }
        if (!buffer) this.desk.tell(`Sampler pad ${slot + 1}: the file could not be read, so the pad plays its own sound again.`, 'warn');
      }
      this.desk.sampleNames[slot] = buffer && path ? path.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '') : null;
      if (!buffer) {
        const data = makeSample(slot);
        buffer = new AudioBuffer({ length: data.length, sampleRate: 44100 });
        buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      }
      this.graph.setSample(slot, buffer);
    }
    this.desk.changed();
  }

  // ---- where the player is

  show(view: View): void {
    this.view = view;
    this.importing = false;
    // The laptop belongs to the music while people are listening.
    this.stems.setPaused(view.name === 'gig');
    this.changed();
  }

  /** Free play shows what the player has unlocked, the full desk shows everything. Both leave their progress alone. */
  async openDesk(mode: 'free' | 'full', minutes?: number): Promise<void> {
    this.lessons.stop();
    if (this.mix) await this.endMix();
    this.desk.clear();
    this.desk.notice = null;
    this.judge.reset();
    const level = mode === 'full' ? FULL_LEVEL : deskLevel(this.progress, this.settings);
    this.desk.setGear(level);
    this.judge.skills = skillsAt(level);
    // Said once more here, because the message from the start was on another page.
    if (this.outputs.problem) this.desk.tell(this.outputs.problem, 'warn');
    this.show({ name: 'desk', mode });
    await this.ctx.resume();
    this.freeUntil = minutes ? this.engine.now() + minutes * 60 : null;
    await this.startMix();
  }

  /** Off the desk. A mix with something in it is kept for a look back. */
  async leaveDesk(): Promise<Recording | null> {
    this.freeUntil = null;
    this.setChaos(false);
    this.desk.closePanel();
    return this.endMix();
  }

  async leaveToMap(): Promise<void> {
    const saved = this.view.name === 'desk' ? await this.leaveDesk() : null;
    if (this.view.name === 'gig') await this.endMix(false);
    this.desk.recording = false;
    if (this.desk.microphone) this.desk.toggleMicrophone();
    this.lessons.leave();
    this.show(saved ? { name: 'replay', id: saved.id } : { name: 'home' });
    this.fadeOut();
  }

  home(): void { this.lessons.leave(); this.show({ name: 'home' }); this.fadeOut(); }

  /** Everything stops, quickly but without a bang. */
  fadeOut(): void {
    const { engine } = this;
    if (!this.playing()) { this.desk.clear(); return; }
    const from = [engine.decks[0].volume, engine.decks[1].volume] as const;
    const start = performance.now();
    const step = (): void => {
      // Another desk is open by now. It has already cleared the decks, and what is on them belongs to it.
      if (this.lessons.scene || ['desk', 'drill', 'gig'].includes(this.view.name)) return;
      const left = Math.max(0, 1 - (performance.now() - start) / 500);
      for (const d of DECKS) engine.setVolume(d, from[d] * left);
      if (left > 0) setTimeout(step, 20); else this.desk.clear();
    };
    step();
  }

  /** The settings, the help and the pairs are read, not played, so whatever was running stops first. */
  open(view: Extract<View, { name: 'settings' | 'help' | 'graduation' | 'pairs' }>): void { this.lessons.leave(); this.show(view); this.fadeOut(); }

  /** Both songs of a pair on the full desk, in tempo. For a mashup, the music of one and the voice of the other. */
  async tryPair({ a, b, kind }: Pair): Promise<void> {
    if (a.file === null || b.file === null) return;
    await this.openDesk('full');
    const { desk, engine } = this;
    const on = [a.file, b.file];
    const loaded = await Promise.all(DECKS.map((d) => desk.load(d, on[d]!, { force: true })));
    if (loaded.includes(false)) return;
    engine.setSync(1, true);
    const here = (d: DeckId): boolean => this.view.name === 'desk' && engine.decks[d].track?.id === on[d];
    if (kind === 'mix') { desk.tell(`Press Play on deck 1. When ${b.title} should come in, press Play on deck 2 and slide the crossfader over. Sync is on.`); return; }
    const split = (d: DeckId): void => { if (d === 0) engine.instrumental(0); else engine.onlyStem(1, 'vocal'); };
    const ready = (): boolean => DECKS.every((d) => engine.decks[d].hasStems);
    const go = (): void => { DECKS.forEach(split); desk.tell(`The music of ${a.title} is on deck 1, the voice of ${b.title} on deck 2, with Sync on. Press Play on both.`, 'good'); };
    if (ready()) { go(); return; }
    this.stems.add(DECKS.filter((d) => !engine.decks[d].hasStems).map((d) => on[d]!));
    desk.tell(`Taking the songs apart first, so that only the music of ${a.title} and the voice of ${b.title} are left. You will be told when they are ready.`);
    const look = (): void => {
      const failed = this.stems.jobs.find((j) => on.includes(j.id) && j.state === 'failed');
      if (DECKS.every(here) && !failed && !ready()) return;
      for (const stop of stops) stop();
      if (!DECKS.every(here)) return;
      if (failed) desk.tell(`${failed.title} could not be taken apart: ${failed.note}`, 'warn'); else go();
    };
    const stops = [desk.subscribe(look), this.stems.subscribe(look)];
  }

  get chaosOpen(): boolean { return this.settings.openAll || gigPassed(this.progress, 2); }

  setChaos(on: boolean): void {
    if (on === (this.chaos !== null)) return;
    this.chaos?.end();
    const mark = (kind: 'good' | 'bad' | 'info', title: string, detail: string): void => { this.mix?.moments.push({ time: this.engine.now(), kind, title, detail }); };
    this.chaos = on ? new Chaos(this.booth, {
      strike: (f) => { this.desk.tell('Something just went wrong. Listen, and find it.', 'warn'); mark('info', 'Fault', f.what); },
      hint: (f) => this.desk.tell(`${f.what} ${f.how}`, 'warn'),
      saved: (f, seconds) => { this.desk.tell(`Saved after ${inSeconds(seconds)}. ${this.chaos!.saved} so far tonight.`, 'good'); mark('good', 'Saved', f.what); },
      lost: (f) => { this.desk.tell(`${f.what} Eight bars went by, so it has been put right for you.`, 'warn'); mark('bad', 'Fault not found', f.what); },
    }) : null;
    if (on) this.desk.tell('Chaos mode: things will break while you mix. You have eight bars to put each one right.');
    this.changed();
  }

  // ---- mixes and recordings

  async startMix(name?: string, gig: string | null = 'free', log?: MixLog): Promise<void> {
    this.keepMix = gig !== 'free';
    this.mix = log ?? new MixLog(this.engine, this.judge, this.library, this.coach);
    if (!log) this.mix.onNote = (t) => this.desk.tell(t.sentence, t.score >= 60 ? 'good' : 'warn');
    try { await this.recorder.start(name ?? `Free play, ${today()}`, gig); } catch (error) { this.desk.tell(`This mix cannot be recorded: ${error instanceof Error ? error.message : String(error)}`, 'warn'); }
  }

  /** Close the recording. Without `keep` it stays only when the player mixed something, and only the last few of those. */
  async endMix(keep = this.keepMix): Promise<Recording | null> {
    const { mix, recorder } = this;
    this.mix = null;
    mix?.end();
    if (!recorder.running) return null;
    const zero = recorder.startedAt;
    if (!mix || zero === null || !(keep || mix.transitions.length > 0)) { await recorder.discard(); return null; }
    const saved = await recorder.stop(mix.timeline(zero));
    if (!saved) return null;
    this.lastMix = mix.transitions.length > 0 ? saved.id : null;
    this.recordings = [...this.recordings, saved];
    for (const old of this.recordings.filter((r) => r.gig === 'free').slice(0, -3)) await this.deleteRecording(old.id);
    this.changed();
    return saved;
  }

  get recordings(): Recording[] { return this.boot.recordings; }
  set recordings(list: Recording[]) { this.boot.recordings = list; }
  async deleteRecording(id: string): Promise<void> {
    await this.bridge.call('deleteRecording', id);
    this.recordings = this.recordings.filter((r) => r.id !== id);
    if (this.lastMix === id) this.lastMix = null;
    this.changed();
  }

  openImport(open = true): void { this.importing = open; this.changed(); }

  /** Files or folders the player picked or dropped. */
  async importSongs(paths: string[], asList = false): Promise<{ added: number; problems: string[]; list: string | null }> {
    const result = await this.library.import(paths);
    const list = asList ? this.listOf(paths) : null;
    this.changed();
    return { ...result, list };
  }

  /** A folder of songs is a playlist the player has already made, so it becomes a list under its own name. */
  private listOf(paths: string[]): string | null {
    const { library } = this;
    const ids = new Map([...library.tracks.values()].map((t) => [t.source, t.id]));
    const inOrder = paths.flatMap((p) => ids.get(p) ?? []);
    const folder = folderOf(paths);
    if (inOrder.length === 0 || !folder) return null;
    // The same folder again fills up its own list. Another folder of the same name, such as "CD 1", gets a list of its own.
    const same = library.lists.find((l) => l.kind === 'list' && l.trackIds.some((id) => inOrder.includes(id)) && (l.name === folder || l.name.startsWith(`${folder} (`)));
    let name = folder;
    for (let n = 2; !same && library.lists.some((l) => l.name === name); n++) name = `${folder} (${n})`;
    const list = same ?? library.addList(name, 'list');
    library.addToList(list.id, inOrder);
    return list.name;
  }

  /** The Record button. The desk remembers the last mixes by itself. This one is kept for good, from here to the next press. */
  private async record(on: boolean): Promise<void> {
    if (this.view.name !== 'desk') return;
    try {
      const saved = await this.endMix(!on);
      if (saved && !on) this.desk.tell(`Saved as ${saved.name}.`, 'good');
      await this.startMix(on ? `Mix of ${today()}` : undefined, on ? null : 'free');
    } catch (error) {
      this.desk.recording = false;
      this.desk.tell(`Recording did not work: ${error instanceof Error ? error.message : String(error)}`, 'warn');
    }
    this.changed();
  }

  private async useMicrophone(on: boolean): Promise<void> {
    if (!on) { this.graph.microphone(null, 0); this.mic?.getTracks().forEach((t) => t.stop()); this.mic = null; return; }
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      this.graph.microphone(this.mic, 0.9);
    } catch {
      this.desk.microphone = false;
      this.desk.tell('No microphone was found, or Windows does not allow it. Check the microphone privacy settings.', 'warn');
    }
  }

  playing(): boolean { return DECKS.some((d) => this.engine.decks[d].playing); }
}

export const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('The app has not started yet');
  useSyncExternalStore(app.subscribe, () => app.version);
  return app;
}

/** The desk, drawn again whenever a button, a track or the layout changes. Never for every frame. */
export function useDesk(): Desk {
  const app = useContext(AppContext)!;
  useSyncExternalStore(app.desk.subscribe, () => app.desk.version);
  return app.desk;
}

export function useLibrary(): Library {
  const app = useContext(AppContext)!;
  useSyncExternalStore(app.library.subscribe, () => app.library.version);
  return app.library;
}

export function useTick(tick: () => void): void {
  const app = useContext(AppContext)!;
  useEffect(() => { app.ticks.add(tick); return () => { app.ticks.delete(tick); }; });
}
