import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import { AudioGraph } from '@/audio/graph';
import { Engine } from '@/audio/engine';
import type { MeterReading } from '@/audio/backend';
import { Controls } from '@/desk/controls';
import { Desk } from '@/desk/desk';
import { Library } from '@/desk/library';
import { frames } from '@/desk/frame';
import { GridEditor } from '@/desk/grid-editor';
import { Loader } from '@/desk/loader';
import { StemQueue } from '@/desk/stem-queue';
import { makeSample } from '@/pack/samples';
import type { BootData, Progress, Settings, VibeBridge } from '@/shared/model';
import { DECKS, type DeckId, type Waveform } from '@/shared/types';
import { Outputs } from './outputs';
import { Recorder } from './recorder';

declare global { interface Window { vibe: VibeBridge } }

export type View = { name: 'desk'; mode: 'free' | 'full' };

/** Everything that lives as long as the window: sound, desk, collection and his progress. */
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
  grid: GridEditor | null = null;
  importing = false;
  editingPad: number | null = null;
  /** Keyboard shortcuts only act while the desk is on screen. */
  deskOpen = true;
  /** Set while Space taps along, with the time of the key event. */
  onTap: ((timeStamp: number) => void) | null = null;
  /** Takes every key first, for learning a new shortcut. */
  capture: ((event: KeyboardEvent) => boolean) | null = null;
  private mic: MediaStream | null = null;
  readonly frames = frames;
  view: View = { name: 'desk', mode: 'full' };

  private constructor(
    readonly bridge: VibeBridge, readonly ctx: AudioContext, readonly graph: AudioGraph, readonly engine: Engine,
    readonly library: Library, readonly loader: Loader, readonly desk: Desk, readonly boot: BootData, public progress: Progress,
  ) {
    this.controls = new Controls(desk);
    this.stems = new StemQueue(library, loader, desk, { cancel: () => bridge.call('cancelSeparation'), pause: (on) => bridge.call('pauseSeparation', on) });
    this.recorder = new Recorder(bridge, graph);
    this.outputs = new Outputs(ctx, graph);
    desk.host = { record: (on) => { void this.record(on); }, microphone: (on) => { void this.useMicrophone(on); }, editPad: (index) => { this.editingPad = index; this.changed(); } };
    engine.on('meter', (reading) => { this.meter = reading; });
    engine.on('load', ({ deck, track }) => {
      this.waves[deck] = null;
      void library.waveform(track).then((wave) => { if (engine.decks[deck].track?.id === track.id) this.waves[deck] = wave; });
    });
    engine.on('eject', ({ deck }) => { this.waves[deck] = null; });
    setInterval(() => { desk.tick(); this.grid?.tick(); for (const tick of this.ticks) tick(); }, 1000 / 40);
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
    void app.loadSamples();
    void loader.refreshStems().then(() => app.changed());
    if (boot.recovered) desk.tell(boot.recovered, 'warn');
    return app;
  }

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  changed(): void { this.version++; for (const l of this.listeners) l(); }

  get settings(): Settings { return this.desk.settings; }

  async saveSettings(change: Partial<Settings>): Promise<void> {
    this.desk.settings = { ...this.desk.settings, ...change };
    this.desk.changed();
    this.changed();
    await this.bridge.call('saveSettings', this.desk.settings);
  }

  async saveProgress(progress: Progress): Promise<void> {
    this.progress = progress;
    this.changed();
    await this.bridge.call('saveProgress', progress);
  }

  /** The eight sampler sounds: ours, or his own files where he chose one. */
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

  /** Free play shows what he has unlocked, the full desk shows everything. */
  openDesk(mode: 'free' | 'full'): void {
    this.view = { name: 'desk', mode };
    this.desk.showAll();
    this.changed();
  }

  openGrid(deck: DeckId): void { this.grid = new GridEditor(this.desk, deck); this.changed(); }
  closeGrid(): void { this.grid = null; this.changed(); }
  openImport(open = true): void { this.importing = open; this.changed(); }

  /** Files or folders he picked or dropped. */
  async importSongs(paths: string[]): Promise<{ added: number; problems: string[] }> {
    const result = await this.library.import(paths);
    this.changed();
    return result;
  }

  private async record(on: boolean): Promise<void> {
    try {
      if (on) await this.recorder.start(`Mix of ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`, null);
      else { const saved = await this.recorder.stop({ spans: [], moments: [], transitions: [], barSeconds: 2 }); if (saved) { this.boot.recordings = [saved, ...this.boot.recordings]; this.desk.tell(`Saved as ${saved.name}.`, 'good'); } }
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
