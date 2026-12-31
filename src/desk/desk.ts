import type { Engine } from '@/audio/engine';
import { DEFAULT_SETTINGS, type PadSetup, type Settings } from '@/shared/model';
import { trimKnob } from '@/shared/curves';
import { OWN } from '@/shared/tuning';
import { DECKS, other, type CrossfaderCurve, type DeckId, type Grid, type OutputMode, type Track, type TrackAudio } from '@/shared/types';
import { actionName, comboName, keyMap, keyProblem, moveKey, resetKey, withoutKey, comboOf, type KeyLike } from '@/script/keys';
import { Scripts, type Held } from '@/script/scripts';
import { FULL_LEVEL, GEAR, type Gear } from './gear';
import { BeatFix, GridEditor } from './grid-editor';
import type { Library, SortKey } from './library';
import { openPages, PAD_PAGES, padsOf, type PadPage } from './pads';
import { addTo, moved, without, type Part, type Plan } from './plan';

export type Tone = 'info' | 'warn' | 'good';
export interface Notice { text: string; tone: Tone; at: number }

/** What the desk needs from the page around it. Bots play without any of it. */
export interface Host {
  record(on: boolean): void;
  microphone(on: boolean): void;
  /** Keep the settings for the next time. */
  save(settings: Settings): void;
  /** Take this song apart into its parts, if nobody has asked yet. The answer is what to tell the player. */
  split(id: string): string;
  /** Seconds between the audio clock and the player's ears. */
  lag(): number;
}
const NO_HOST: Host = { record: () => undefined, microphone: () => undefined, save: () => undefined, split: () => '', lag: () => 0 };

/** What stands in the place of the track list. */
export type Panel = 'beat' | 'grid' | 'pad' | 'keys' | 'midi';
export interface Draft extends PadSetup { index: number; problem: string | null }

/** A name for a pad the player did not name. */
const shortName = (script: string): string => { const words = script.replace(/[%'"&]/g, ' ').replace(/_/g, ' ').split(/\s+/).filter(Boolean).slice(0, 3).join(' '); return words[0]!.toUpperCase() + words.slice(1); };

export interface Source { load(track: Track): Promise<{ audio: TrackAudio }> }

export interface LoadOptions {
  /** Load even when the room is listening to this deck. */
  force?: boolean;
  /** A copy without the player's cues and loops, and without saving new ones. For drills. */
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

  panel: Panel | null = null;
  grid: GridEditor | null = null;
  /** The custom pad the player is writing. */
  draft: Draft | null = null;
  /** The command that waits for its new key. */
  learning: string | null = null;
  planOpen = false;

  /** Told about every pad, key and MIDI button that runs a command. */
  readonly uses = new Set<(source: string, script: string, deck: DeckId) => void>();

  private readonly listeners = new Set<() => void>();
  private readonly tokens: [number, number] = [0, 0];
  private readonly fresh: [boolean, boolean] = [false, false];
  private readonly held = new Map<string, Held>();
  private readonly ownMarks: [string, string] = ['', ''];
  /** What each deck is busy loading. The next song waits for it. */
  private readonly turns: [Promise<boolean>, Promise<boolean>] = [Promise.resolve(false), Promise.resolve(false)];
  private readonly asFresh: [boolean, boolean] = [false, false];

  constructor(readonly engine: Engine, readonly library: Library, private readonly source: Source, settings: Settings = DEFAULT_SETTINGS) {
    this.settings = settings;
    library.preferOwn = settings.ownSongs;
    this.scripts = new Scripts(this);
    engine.on('change', ({ deck }) => { if (deck !== null) this.keepMarks(deck); this.changed(); });
  }

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  changed(): void { this.version++; for (const l of this.listeners) l(); }

  tick(): void { this.engine.tick(); this.scripts.tick(); }

  /** Say something short on the desk. */
  tell(text: string, tone: Tone = 'info'): void { this.notice = { text, tone, at: this.engine.now() }; this.changed(); }

  // ---- which controls the player has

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
    // Pressed again while it is on its way: it is the same song, so nothing starts over.
    if (this.loading[deck] === id && this.asFresh[deck] === (options.fresh ?? false)) return this.turns[deck];
    const token = ++this.tokens[deck];
    this.asFresh[deck] = options.fresh ?? false;
    this.loading[deck] = id;
    this.activeDeck = deck;
    this.changed();
    // A song is a second of work and up to a gigabyte of memory. Pressed ten times in a row, only the last one is worth it.
    const before = this.turns[deck];
    const mine = before.then(() => (token === this.tokens[deck] ? this.bring(deck, found, token, options) : false));
    this.turns[deck] = mine;
    return mine;
  }

  private async bring(deck: DeckId, found: Track, token: number, options: LoadOptions): Promise<boolean> {
    const { id } = found;
    try {
      // It may have been tidied away into another folder, or be next in line for a better look at its beat.
      if (found.missing) await this.library.findMoved();
      await this.library.settled(id);
      const { audio } = await this.source.load(found);
      if (found.missing) void this.library.recheck();
      if (token !== this.tokens[deck]) return false;
      const ready = await this.engine.ready(audio);
      if (token !== this.tokens[deck]) return false;
      const none = (): null[] => Array.from({ length: 8 }, () => null);
      this.fresh[deck] = options.fresh ?? false;
      const track = options.fresh ? { ...found, cue: null, hotCues: none(), savedLoops: none() } : found;
      this.ownMarks[deck] = '';
      this.engine.load(deck, track, audio, ready);
      // Until the player has a Gain knob, songs of every loudness come in equally strong.
      if (!this.can('gain') && !found.source.startsWith('practice:') && found.analysis) this.engine.setKnob(deck, 'gain', trimKnob(OWN.loudness - found.analysis.loudness));
      this.ownMarks[deck] = this.marks(deck);
      if (this.unsure(found) && this.can('beat')) this.tell(`The beat of ${found.title} was hard to hear. Press "Beat off?" on deck ${deck + 1} and tap along, so that Sync gets it right.`);
      return true;
    } catch (error) {
      if (token === this.tokens[deck]) this.tell(error instanceof Error ? error.message : String(error), 'warn');
      if (!found.source.startsWith('practice:')) await this.library.recheck();
      return false;
    } finally {
      if (token === this.tokens[deck]) this.loading[deck] = null;
      this.changed();
    }
  }

  /** New sound for the song that is already loaded, usually its finished stems. A song that plays goes on playing. */
  async refresh(deck: DeckId): Promise<boolean> {
    const { track } = this.engine.decks[deck];
    if (!track) return false;
    try {
      const { audio } = await this.source.load(track);
      const ready = await this.engine.ready(audio);
      return this.engine.decks[deck].track?.id === track.id && this.engine.upgrade(deck, audio, ready);
    } catch { return false; /* the song on the deck keeps playing as it is */ }
  }

  /** The buttons Acapella and Instrumental. A song that is still in one piece is taken apart first. */
  voiceOnly(deck: DeckId): void { if (this.inParts(deck)) this.engine.onlyStem(deck, 'vocal'); }
  voiceOut(deck: DeckId): void { if (this.inParts(deck)) this.engine.instrumental(deck); }

  private inParts(deck: DeckId): boolean {
    const { track, hasStems } = this.engine.decks[deck];
    if (!track) this.tell('Load a song on this deck first.', 'warn');
    else if (!hasStems) this.tell(this.host.split(track.id));
    return hasStems;
  }

  /** Nobody can tell yet whether Sync will be right with this song. */
  unsure(track: Track): boolean { return track.analysis?.sure === false && !track.gridChecked; }

  /** A repaired beatgrid, for the deck and for good. In a drill the deck holds a copy, which only `keep` writes through. */
  setGrid(deck: DeckId, grid: Grid, keep = false): void {
    const { track } = this.engine.decks[deck];
    if (!track?.analysis) return;
    this.engine.setGrid(deck, grid);
    if (!this.fresh[deck] || keep) this.library.update(track.id, { analysis: { ...track.analysis, grid } });
  }

  get busy(): boolean { return this.loading.some((l) => l !== null); }

  async loadSelected(deck: DeckId): Promise<boolean> {
    if (!this.browser.selected) { this.tell('Pick a song in the list first.', 'warn'); return false; }
    return this.load(deck, this.browser.selected);
  }

  /** Takes the song off a deck, also one that is still on its way there. */
  takeOff(deck: DeckId): void {
    this.tokens[deck]++;
    this.loading[deck] = null;
    this.engine.eject(deck);
    this.changed();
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
    this.closePanel();
    this.planOpen = false;
    this.changed();
  }

  // ---- cues and loops the player sets are kept with the song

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
    if (!pad.script) { this.editPad(index); return; }
    this.hold(`pad ${deck} ${index}`, pad.script, deck);
  }

  padUp(deck: DeckId, index: number): void { this.letGo(`pad ${deck} ${index}`); }

  padClear(deck: DeckId, index: number): void {
    const pad = padsOf(this, this.padPage[deck])[index]!;
    if (pad.clear) this.scripts.run(pad.clear, { deck });
    else if (this.padPage[deck] === 'custom') this.editPad(index);
  }

  // ---- editors: beatgrid, custom pads, keys, plan

  change(change: Partial<Settings>): void { this.settings = { ...this.settings, ...change }; this.library.preferOwn = this.settings.ownSongs; this.host.save(this.settings); this.changed(); }

  /** Open one of the editors in the place of the track list. The same button closes it. */
  openPanel(panel: Panel): void { const open = this.panel === panel; this.closePanel(); if (!open) this.panel = panel; this.changed(); }
  closePanel(): void { const { grid } = this; this.panel = null; this.grid = null; grid?.leave(); this.draft = null; this.learning = null; this.changed(); }

  openGrid(deck: DeckId): void { this.closePanel(); this.panel = 'grid'; this.grid = new GridEditor(this, deck); this.changed(); }

  /** "Beat off?" on a deck. The same button closes it. */
  openBeat(deck: DeckId): void {
    const open = this.grid instanceof BeatFix && this.grid.deck === deck;
    this.closePanel();
    if (open || !this.engine.decks[deck].track?.analysis) return;
    this.panel = 'beat';
    this.grid = new BeatFix(this, deck);
    this.changed();
  }
  get fix(): BeatFix | null { return this.grid instanceof BeatFix ? this.grid : null; }

  /** The beat has moved, so a cue point that nobody set moves along to the first bar. */
  freshCue(deck: DeckId): void {
    const { track } = this.engine.decks[deck];
    if (!track) return;
    if (track.cue === null) { this.ownMarks[deck] = ''; this.engine.freshCue(deck); this.ownMarks[deck] = this.marks(deck); }
    this.engine.seek(deck, this.engine.decks[deck].cue);
  }

  /** The player has listened to the beatgrid of this song and says it is right. */
  checkGrid(deck: DeckId, on?: boolean): void {
    const { track } = this.engine.decks[deck];
    if (!track) return;
    const gridChecked = on ?? !track.gridChecked;
    if (this.fresh[deck]) track.gridChecked = gridChecked;
    if (!this.fresh[deck] || this.fix) this.library.update(track.id, { gridChecked });
    this.changed();
  }

  editPad(index: number): void {
    if (!this.can('custom')) return;
    const { label = '', script = '' } = this.settings.customPads[index] ?? {};
    this.closePanel();
    this.panel = 'pad';
    this.draft = { index, label, script, problem: null };
    this.changed();
  }
  write(change: Partial<PadSetup>): void { if (this.draft) { this.draft = { ...this.draft, ...change, problem: null }; this.changed(); } }
  /** Keeps the pad. A command that is not right stays open, with the reason. */
  savePad(): boolean {
    const { draft } = this;
    if (!draft) return false;
    const script = draft.script.trim();
    const problem = script ? Scripts.check(script) : 'Write a command first, for example: loop 4';
    if (problem) { this.draft = { ...draft, problem }; this.changed(); return false; }
    this.setPad(draft.index, { label: draft.label.trim() || shortName(script), script });
    this.closePanel();
    return true;
  }
  setPad(index: number, pad: PadSetup): void { this.change({ customPads: Array.from({ length: 8 }, (_, i) => (i === index ? pad : this.settings.customPads[i] ?? { label: '', script: '' })) }); }
  emptyPad(): void { if (this.draft) { this.setPad(this.draft.index, { label: '', script: '' }); this.closePanel(); } }

  /** The next key the player presses belongs to this command. Null stops waiting. */
  learn(script: string | null): void { this.learning = script; this.changed(); }
  /** Takes a key press while a command waits for one. True when the press was used up here. */
  takeKey(e: KeyLike): boolean {
    const script = this.learning;
    if (script === null) return false;
    if (e.code === 'Escape' && !e.altKey && !e.ctrlKey) { this.learn(null); return true; }
    const problem = keyProblem(e);
    if (problem === '') return true;
    if (problem) { this.tell(problem, 'warn'); return true; }
    const combo = comboOf(e);
    const { own, lost } = moveKey(this.settings.keys, script, combo);
    this.learning = null;
    this.change({ keys: own });
    this.tell(`${comboName(combo)} is now ${actionName(script)}.${lost ? ` It used to be ${actionName(lost)}, which has no key any more.` : ''}`, lost ? 'warn' : 'good');
    return true;
  }
  dropKey(script: string): void { this.learning = null; this.change({ keys: withoutKey(this.settings.keys, script) }); }
  resetKey(script: string): void { this.learning = null; this.change({ keys: resetKey(this.settings.keys, script) }); }
  /** What a combination does right now. */
  keyScript(combo: string): string | undefined { return keyMap(this.settings.keys).get(combo); }

  setPlan(plan: Plan): void { this.change({ plan }); }
  planAdd(part: Part, id: string | null = this.browser.selected): void {
    if (!id) { this.tell('Pick a song in the list first, then add it to the plan.', 'warn'); return; }
    this.setPlan(addTo(this.settings.plan, part, id));
  }
  planDrop(id: string): void { this.setPlan(without(this.settings.plan, id)); }
  planMove(id: string, by: 1 | -1): void { this.setPlan(moved(this.settings.plan, id, by)); }

  setLimiter(on: boolean): void { this.engine.backend.limiter(on); this.change({ limiter: on }); }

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

  browse(change: Partial<Browser>): void {
    // A list opens in the order the player gave it. Everything else is sorted by a column.
    if (change.list !== undefined && change.list !== this.browser.list && !change.sort) {
      const ordered = this.library.lists.find((l) => l.id === change.list)?.kind === 'list';
      if (ordered || this.browser.sort === 'order') Object.assign(this.browser, { sort: ordered ? 'order' : 'title', down: false });
    }
    Object.assign(this.browser, change);
    this.changed();
  }

  // ---- whole desk

  setCurve(curve: CrossfaderCurve): void { this.engine.setCurve(curve); this.change({ curve }); }
  setOutput(output: OutputMode): void { this.engine.setOutput(output); this.change({ output }); }
  toggleRecording(): void { this.recording = !this.recording; this.host.record(this.recording); this.changed(); }
  toggleMicrophone(): void { this.microphone = !this.microphone; this.host.microphone(this.microphone); this.changed(); }

  toggleSandbox(): void {
    if (this.engine.sandbox) { this.engine.leaveSandbox(); this.tell('Back in the room, exactly where the crowd is.'); return; }
    if (this.engine.enterSandbox()) this.tell('Sandbox: the room keeps hearing the song. Try the next mix, only you hear it.');
    else this.tell('Start a song first. The sandbox needs something for the room to hear.', 'warn');
  }
}
