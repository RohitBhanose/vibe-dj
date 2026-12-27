import type { Engine } from '@/audio/engine';
import { DEFAULT_SETTINGS, type Settings } from '@/shared/model';
import { DECKS, other, type CrossfaderCurve, type DeckId, type Grid, type OutputMode, type Track, type TrackAudio } from '@/shared/types';
import { Scripts, type Held } from '@/script/scripts';
import { FULL_LEVEL, GEAR, type Gear } from './gear';
import type { Library, SortKey } from './library';
import { openPages, PAD_PAGES, padsOf, type PadPage } from './pads';

export type Tone = 'info' | 'warn' | 'good';
export interface Notice { text: string; tone: Tone; at: number }

/** What the desk needs from the page around it. Bots play without any of it. */
export interface Host {
  record(on: boolean): void;
  microphone(on: boolean): void;
  editPad(index: number): void;
}
const NO_HOST: Host = { record: () => undefined, microphone: () => undefined, editPad: () => undefined };

export interface Source { load(track: Track): Promise<{ audio: TrackAudio }> }

export interface LoadOptions {
  /** Load even when the room is listening to this deck. */
  force?: boolean;
  /** A copy without his cues and loops, and without saving new ones. For drills. */
  fresh?: boolean;
}

export interface Browser { list: string | null; search: string; sort: SortKey; down: boolean; selected: string | null }

/**
 * Everything on and around the desk that is not sound: which controls are unlocked, pads, commands,
 * the browser and loading. The screen, the keyboard, MIDI, demo hands and bots all use this.
 */
export class Desk {
  readonly scripts: Scripts;
  level = 1;
  /** Controls a drill has put away. */
  readonly hidden = new Set<Gear>();
  readonly padPage: [PadPage, PadPage] = ['hotcues', 'hotcues'];
  activeDeck: DeckId = 0;
  readonly loading: [string | null, string | null] = [null, null];
  readonly browser: Browser = { list: null, search: '', sort: 'title', down: false, selected: null };
  recording = false;
  microphone = false;
  notice: Notice | null = null;
  sampleNames: (string | null)[] = Array.from({ length: 8 }, () => null);
  settings: Settings;
  host: Host = NO_HOST;
  version = 0;

  /** Told about every pad, key and MIDI button that runs a command. */
  readonly uses = new Set<(source: string, script: string, deck: DeckId) => void>();

  private readonly listeners = new Set<() => void>();
  private readonly tokens: [number, number] = [0, 0];
  private readonly fresh: [boolean, boolean] = [false, false];
  private readonly held = new Map<string, Held>();
  private readonly ownMarks: [string, string] = ['', ''];
  private readonly stale: [boolean, boolean] = [false, false];

  constructor(readonly engine: Engine, readonly library: Library, private readonly source: Source, settings: Settings = DEFAULT_SETTINGS) {
    this.settings = settings;
    this.scripts = new Scripts(this);
    engine.on('act', ({ deck, name }) => { if (name === 'stop' && this.stale[deck]) void this.refresh(deck); });
    engine.on('change', ({ deck }) => { if (deck !== null) this.keepMarks(deck); this.changed(); });
  }

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  changed(): void { this.version++; for (const l of this.listeners) l(); }

  tick(): void { this.engine.tick(); this.scripts.tick(); }

  /** Say something short on the desk. */
  tell(text: string, tone: Tone = 'info'): void { this.notice = { text, tone, at: this.engine.now() }; this.changed(); }

  // ---- which controls he has

  can(gear: Gear): boolean { return GEAR[gear] <= this.level && !this.hidden.has(gear); }

  setGear(level: number, hidden: Iterable<Gear> = []): void {
    this.level = level;
    this.hidden.clear();
    for (const gear of hidden) this.hidden.add(gear);
    for (const deck of DECKS) if (!openPages(this).some((p) => p.id === this.padPage[deck])) this.padPage[deck] = 'hotcues';
    this.changed();
  }

  showAll(): void { this.setGear(FULL_LEVEL); }

  // ---- loading

  /** True when the song is on the deck. False when it could not be, with the reason in the notice. */
  async load(deck: DeckId, id: string, options: LoadOptions = {}): Promise<boolean> {
    const found = this.library.get(id);
    if (!found) { this.tell('That song is no longer in your collection.', 'warn'); return false; }
    if (!options.force && this.engine.decks[deck].playing && this.engine.level(deck) > 0.06) {
      this.tell(`The room is listening to deck ${deck + 1}. Load deck ${other(deck) + 1}, or pause this one first.`, 'warn');
      return false;
    }
    const token = ++this.tokens[deck];
    this.loading[deck] = id;
    this.activeDeck = deck;
    this.changed();
    try {
      const { audio } = await this.source.load(found);
      if (token !== this.tokens[deck]) return false;
      const none = (): null[] => Array.from({ length: 8 }, () => null);
      this.fresh[deck] = options.fresh ?? false;
      const track = options.fresh ? { ...found, cue: null, hotCues: none(), savedLoops: none() } : found;
      this.ownMarks[deck] = '';
      this.stale[deck] = false;
      this.engine.load(deck, track, audio);
      this.ownMarks[deck] = this.marks(deck);
      if (found.analysis?.drifts && !options.fresh) this.tell(`${found.title} was played by hand, so its tempo drifts. Sync can slip. Listen and nudge.`);
      return true;
    } catch (error) {
      if (token === this.tokens[deck]) this.tell(error instanceof Error ? error.message : String(error), 'warn');
      return false;
    } finally {
      if (token === this.tokens[deck]) this.loading[deck] = null;
      this.changed();
    }
  }

  /** New sound for the song that is already loaded, usually its finished stems. Waits until the deck stops. */
  async refresh(deck: DeckId): Promise<void> {
    const { track, playing } = this.engine.decks[deck];
    if (!track) return;
    this.stale[deck] = playing;
    if (playing) return;
    try {
      const { audio } = await this.source.load(track);
      if (this.engine.decks[deck].track?.id === track.id && !this.engine.upgrade(deck, audio)) this.stale[deck] = true;
    } catch { /* the song on the deck keeps playing as it is */ }
  }

  /** A repaired beatgrid, for the deck and for good. */
  setGrid(deck: DeckId, grid: Grid): void {
    const { track } = this.engine.decks[deck];
    if (!track?.analysis) return;
    this.engine.setGrid(deck, grid);
    if (!this.fresh[deck]) this.library.update(track.id, { analysis: { ...track.analysis, grid } });
  }

  get busy(): boolean { return this.loading.some((l) => l !== null); }

  async loadSelected(deck: DeckId): Promise<boolean> {
    if (!this.browser.selected) { this.tell('Pick a song in the list first.', 'warn'); return false; }
    return this.load(deck, this.browser.selected);
  }

  /** Stop everything and clear both decks, between drills. */
  clear(): void {
    this.scripts.stopAll();
    this.releaseAll();
    const { engine } = this;
    if (engine.sandbox) engine.leaveSandbox();
    engine.cutCrossfader(false);
    for (const deck of DECKS) {
      this.tokens[deck]++;
      this.loading[deck] = null;
      this.padPage[deck] = 'hotcues';
      engine.eject(deck);
      engine.resetDeck(deck);
    }
    engine.setCrossfader(0.5);
    engine.setQuantize(true);
    this.changed();
  }

  // ---- cues and loops he sets are kept with the song

  private marks(deck: DeckId): string {
    const { cue, hotCues, savedLoops } = this.engine.decks[deck];
    return JSON.stringify([cue, hotCues, savedLoops]);
  }

  private keepMarks(deck: DeckId): void {
    const { track, cue, hotCues, savedLoops } = this.engine.decks[deck];
    if (!track || this.fresh[deck] || this.ownMarks[deck] === '') return;
    const marks = this.marks(deck);
    if (marks === this.ownMarks[deck]) return;
    this.ownMarks[deck] = marks;
    this.library.update(track.id, { cue, hotCues: hotCues.map((c) => (c ? { ...c } : null)), savedLoops: savedLoops.map((l) => (l ? { ...l } : null)) });
  }

  // ---- pads

  setPadPage(deck: DeckId, page: PadPage): void {
    const info = PAD_PAGES.find((p) => p.id === page)!;
    if (!this.can(info.gear)) return;
    this.padPage[deck] = page;
    this.changed();
  }

  nextPadPage(deck: DeckId, by = 1): void {
    const pages = openPages(this);
    if (pages.length === 0) return;
    const at = pages.findIndex((p) => p.id === this.padPage[deck]);
    this.setPadPage(deck, pages[(at + by + pages.length) % pages.length]!.id);
  }

  padDown(deck: DeckId, index: number): void {
    if (index > 0 && !this.can('hotcues')) return;
    this.activeDeck = deck;
    const pad = padsOf(this, this.padPage[deck])[index]!;
    if (!pad.script) { this.host.editPad(index); return; }
    this.hold(`pad ${deck} ${index}`, pad.script, deck);
  }

  padUp(deck: DeckId, index: number): void { this.letGo(`pad ${deck} ${index}`); }

  padClear(deck: DeckId, index: number): void {
    const pad = padsOf(this, this.padPage[deck])[index]!;
    if (pad.clear) this.scripts.run(pad.clear, { deck });
    else if (this.padPage[deck] === 'custom') this.host.editPad(index);
  }

  // ---- things that are held: pads, keys, MIDI buttons

  hold(source: string, script: string, deck: DeckId = this.activeDeck, polite = false): void {
    this.letGo(source);
    this.held.set(source, this.scripts.run(script, { deck, polite }));
    for (const told of this.uses) told(source, script, deck);
  }

  letGo(source: string): void {
    const held = this.held.get(source);
    this.held.delete(source);
    held?.release();
  }

  releaseAll(): void { for (const source of [...this.held.keys()]) this.letGo(source); }

  // ---- browser

  scrollBrowser(by: number): void {
    const { list, search, sort, down, selected } = this.browser;
    const rows = this.library.view(list, search, sort, down);
    if (rows.length === 0) return;
    const at = rows.findIndex((t) => t.id === selected);
    this.browser.selected = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + by))]!.id;
    this.changed();
  }

  browse(change: Partial<Browser>): void { Object.assign(this.browser, change); this.changed(); }

  // ---- whole desk

  setCurve(curve: CrossfaderCurve): void { this.engine.setCurve(curve); this.settings = { ...this.settings, curve }; this.changed(); }
  setOutput(output: OutputMode): void { this.engine.setOutput(output); this.settings = { ...this.settings, output }; this.changed(); }
  toggleRecording(): void { this.recording = !this.recording; this.host.record(this.recording); this.changed(); }
  toggleMicrophone(): void { this.microphone = !this.microphone; this.host.microphone(this.microphone); this.changed(); }

  toggleSandbox(): void {
    if (this.engine.sandbox) { this.engine.leaveSandbox(); this.tell('Back in the room, exactly where the crowd is.'); return; }
    if (this.engine.enterSandbox()) this.tell('Sandbox: the room keeps hearing the song. Try the next mix, only you hear it.');
    else this.tell('Start a song first. The sandbox needs something for the room to hear.', 'warn');
  }
}
