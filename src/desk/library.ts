import { outline } from '@/pack/compose';
import { SONGS } from '@/pack/songs';
import type { BootData, StemStatus, TrackList, VibeBridge } from '@/shared/model';
import type { Voice } from '@/lessons/voice';
import type { Analysis, Track, Waveform } from '@/shared/types';
import { timeAt } from '@/shared/music';
import { BEAT, OWN } from '@/shared/tuning';
import type { Near } from '@/analysis/tempo';
import { matches, parseRule } from './rules';
import type { Loader } from './loader';

/** 'order' is the order the DJ gave a list. */
export type SortKey = 'order' | 'title' | 'artist' | 'bpm' | 'key' | 'duration' | 'genre' | 'energy' | 'addedAt';
export interface Busy { done: number; total: number; label: string }

const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** A practice track before it has been composed: everything about it is known from its score. */
export function practiceTrack(slug: string): Track {
  const song = SONGS.find((s) => s.slug === slug)!;
  const { duration } = outline(song);
  return {
    id: `practice-${slug}`, source: `practice:${slug}`, title: song.title, artist: 'Practice set', genre: song.genre, duration,
    analysis: null, gridChecked: true, cue: null, hotCues: Array.from({ length: 8 }, () => null), savedLoops: Array.from({ length: 8 }, () => null),
    energy: null, tags: [], hasCover: false, missing: false, addedAt: 0,
  };
}

/** Why a drill cannot be played with this song, or null when it can. */
export function unfit(track: Track): string | null {
  const { analysis } = track;
  if (track.missing) return 'the file has moved';
  if (!analysis) return 'it has not been measured yet';
  const { grid } = analysis;
  if (grid.beatsPerBar !== 4) return `it counts ${grid.beatsPerBar} beats to the bar`;
  if (analysis.sure === false && !track.gridChecked) return 'its beat was hard to hear. Load it on the desk and press "Beat off?"';
  if (analysis.drifts && !analysis.sure && !track.gridChecked) return 'its tempo drifts';
  if (grid.bpm < OWN.slowest || grid.bpm > OWN.fastest) return `${Math.round(grid.bpm)} BPM is too ${grid.bpm < OWN.slowest ? 'slow' : 'fast'}`;
  return timeAt(grid, OWN.beats) > track.duration ? 'it is too short' : null;
}

/** The player's collection, held in memory and written through to the database. */
export class Library {
  readonly tracks = new Map<string, Track>();
  lists: TrackList[] = [];
  busy: Busy | null = null;
  problems: string[] = [];
  private readonly index = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private readonly dirty = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly waveforms = new Map<string, Waveform>();

  constructor(private readonly bridge: VibeBridge, private readonly loader: Loader, boot: BootData) {
    for (const track of boot.tracks) this.put(track);
    this.lists = boot.lists;
  }

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  version = 0;
  private emit(): void { this.version++; for (const l of this.listeners) l(); }

  private put(track: Track): void {
    this.tracks.set(track.id, track);
    this.index.set(track.id, fold(`${track.title} ${track.artist} ${track.genre} ${track.tags.join(' ')}`));
  }

  get(id: string): Track | undefined { return this.tracks.get(id); }

  /** What stems are ready, and where the voice is in a song that was on a deck with them. The loader knows both. */
  get stems(): StemStatus { return this.loader.stems; }
  voice(id: string): Voice | undefined { return this.loader.voices.get(id); }

  /** What the player chose in the settings. */
  preferOwn = true;
  private usableSongs: { version: number; songs: Track[] } | null = null;
  /** The player's own songs that a drill can be played with. */
  get usable(): Track[] {
    if (this.usableSongs?.version !== this.version) this.usableSongs = { version: this.version, songs: [...this.tracks.values()].filter((t) => !t.source.startsWith('practice:') && unfit(t) === null) };
    return this.usableSongs.songs;
  }
  /** Counts the drills that took songs from a list, so that each one goes on where the last one stopped. */
  turn = 0;
  /** How many different songs the drill or the night that is running asks for. */
  private need = 0;
  ask(songs: number): void { if (songs !== this.need) { this.need = songs; this.emit(); } }
  /** From here on the practice songs stay out of sight. */
  get ownOnly(): boolean { return this.preferOwn && this.usable.length >= Math.max(OWN.enough, this.need); }
  /** Why practice songs stand beside the player's own just now, or null when they do not. */
  get filledUp(): string | null {
    const own = this.usable.length;
    return this.preferOwn && own >= OWN.enough && own < this.need ? `This one needs ${this.need} different songs, and ${own} of yours fit. Practice songs fill the rest of the list.` : null;
  }
  /** Everything the player can see and pick. */
  shown(): Track[] { const all = [...this.tracks.values()]; return this.ownOnly ? all.filter((t) => !t.source.startsWith('practice:')) : all; }

  /** Change a track and save it shortly after, together with other changes. */
  update(id: string, change: Partial<Track>): Track | undefined {
    const track = this.tracks.get(id);
    if (!track) return undefined;
    // Decks hold the same object, so change it in place.
    Object.assign(track, change);
    this.put(track);
    this.dirty.add(id);
    this.timer ??= setTimeout(() => { void this.flush(); }, 250);
    this.emit();
    return track;
  }

  /** A whole folder can move, or a drive be unplugged, while the app is open. One look shows which songs are out of reach. */
  async recheck(): Promise<void> {
    const own = [...this.tracks.values()].filter((t) => !t.source.startsWith('practice:'));
    const gone = new Set(await this.bridge.call('gone', own.map((t) => t.source)));
    for (const t of own) t.missing = gone.has(t.source);
    this.emit();
    await this.findMoved();
  }

  /** Files that were tidied away into another folder are found again by themselves. Returns how many. */
  async findMoved(): Promise<number> {
    const lost = [...this.tracks.values()].filter((t) => t.missing);
    if (lost.length === 0) return 0;
    const found = await this.bridge.call('findMoved', lost.map((t) => t.id));
    for (const { id, source } of found) { const t = this.tracks.get(id); if (t) Object.assign(t, { source, missing: false }); }
    if (found.length > 0) this.emit();
    return found.length;
  }

  /** Songs measured by an older version of the beat finder are listened to once more. What the player has checked stays. */
  async renew(): Promise<void> {
    const old = [...this.tracks.values()].filter((t) => !t.source.startsWith('practice:') && !t.missing && !t.gridChecked && t.analysis && (t.analysis.version ?? 1) < BEAT.version);
    if (old.length === 0) return;
    for (const t of old) this.outdated.add(t.id);
    try { await this.analyse(old.map((t) => t.id), 'Listening to your songs again, with a better ear for the beat', true); } finally { this.outdated.clear(); this.emit(); }
  }
  private readonly outdated = new Set<string>();
  private queue: string[] = [];
  /** Resolves once the song has its final beatgrid. One that is about to be played goes to the front of the line. */
  async settled(id: string): Promise<void> {
    if (!this.outdated.has(id)) return;
    const at = this.queue.indexOf(id);
    if (at > 0) this.queue.unshift(...this.queue.splice(at, 1));
    await this.ready(id);
  }

  /** Look for the beat of a song near what the player tapped. Null when the file cannot be read. */
  async listen(id: string, near: Near): Promise<Analysis | null> {
    const track = this.tracks.get(id);
    if (!track?.analysis) return null;
    try { return (await this.loader.analyse(track, track.analysis.grid.beatsPerBar, near)).analysis; } catch { return null; }
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const changed = [...this.dirty].flatMap((id) => this.tracks.get(id) ?? []);
    this.dirty.clear();
    if (changed.length > 0) await this.bridge.call('saveTracks', changed);
  }

  /** Tracks of a list, a filter folder or everything, narrowed by the search box and sorted. */
  view(listId: string | null, search: string, sort: SortKey, down: boolean): Track[] {
    const list = this.lists.find((l) => l.id === listId);
    let found: Track[];
    if (list?.kind === 'list') found = list.trackIds.flatMap((id) => this.tracks.get(id) ?? []);
    else if (list) { const rule = parseRule(list.rule); found = 'error' in rule ? [] : this.shown().filter((t) => matches(rule, t)); }
    else if (listId === 'practice') found = [...this.tracks.values()].filter((t) => t.source.startsWith('practice:'));
    else if (listId === 'mine') found = [...this.tracks.values()].filter((t) => !t.source.startsWith('practice:'));
    else found = this.shown();
    const words = fold(search).split(/\s+/).filter(Boolean);
    if (words.length > 0) found = found.filter((t) => words.every((w) => this.index.get(t.id)!.includes(w) || String(Math.round(t.analysis?.grid.bpm ?? 0)) === w));
    if (sort === 'order') return down ? found.reverse() : found;
    const value = (t: Track): string | number => (sort === 'bpm' ? t.analysis?.grid.bpm ?? 0
      : sort === 'key' ? Number.parseInt(t.analysis?.key ?? '99', 10) * 2 + (t.analysis?.key.endsWith('B') ? 1 : 0)
        : sort === 'energy' ? t.energy ?? 0 : sort === 'duration' || sort === 'addedAt' ? t[sort] : fold(t[sort]));
    const keyed = found.map((t) => ({ t, k: value(t) }));
    keyed.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.t.title < b.t.title ? -1 : 1));
    if (down) keyed.reverse();
    return keyed.map((x) => x.t);
  }

  /** Resolves once the song has been listened to. False when it is not in the collection. */
  async ready(id: string): Promise<boolean> {
    if (this.tracks.get(id)?.analysis && !this.outdated.has(id)) return true;
    if (!this.busy) return false;
    return new Promise((resolve) => {
      const stop = this.subscribe(() => {
        const done = Boolean(this.tracks.get(id)?.analysis) && !(this.outdated.has(id) && this.busy);
        if (done || !this.busy) { stop(); resolve(done); }
      });
    });
  }

  async waveform(track: Track): Promise<Waveform | null> {
    const held = this.waveforms.get(track.id);
    if (held) return held;
    const stored = await this.bridge.call('loadWaveform', track.id);
    if (stored) this.keepWaveform(track.id, stored);
    return stored;
  }

  private keepWaveform(id: string, waveform: Waveform): void {
    this.waveforms.set(id, waveform);
    while (this.waveforms.size > 6) this.waveforms.delete(this.waveforms.keys().next().value!);
  }

  /** First start: compose and analyse the practice tracks. */
  async preparePractice(): Promise<void> {
    // The songs of the very first drills come first, so that the player can start while the rest is being made.
    const order = ['chai-and-chrome', 'front-row-baraat', 'glass-garden'];
    const rank = (slug: string): number => { const at = order.indexOf(slug); return at < 0 ? order.length : at; };
    const missing = SONGS.filter((s) => !this.tracks.get(`practice-${s.slug}`)?.analysis).sort((a, b) => rank(a.slug) - rank(b.slug));
    if (missing.length === 0) return;
    const fresh = missing.map((s) => practiceTrack(s.slug));
    for (const t of fresh) this.put(t);
    await this.bridge.call('saveTracks', fresh);
    await this.analyse(fresh.map((t) => t.id), 'Getting the practice songs ready');
  }

  /** Read tags, then decode and analyse each file. Bad files are reported and left out. */
  async import(paths: string[]): Promise<{ added: number; problems: string[] }> {
    this.problems = [];
    const known = new Set([...this.tracks.values()].map((t) => t.source));
    const fresh: Track[] = [];
    for (let i = 0; i < paths.length; i += 25) {
      this.busy = { done: i, total: paths.length, label: 'Reading files' };
      this.emit();
      for (const result of await this.bridge.call('importFiles', paths.slice(i, i + 25))) {
        if (result.error) this.problems.push(result.error);
        else if (result.track && !known.has(result.track.source)) { this.put(result.track); known.add(result.track.source); fresh.push(result.track); }
      }
    }
    const before = this.tracks.size;
    await this.analyse(fresh.map((t) => t.id), 'Listening for the beat');
    const lost = before - this.tracks.size;
    return { added: fresh.length - lost, problems: this.problems };
  }

  /** With `keep`, a song that cannot be read now stays as it is. Otherwise it leaves the collection. */
  async analyse(ids: string[], label: string, keep = false): Promise<void> {
    let done = 0;
    const next = [...ids];
    this.queue = next;
    const report = (): void => { this.busy = { done, total: ids.length, label }; this.emit(); };
    report();
    const one = async (): Promise<void> => {
      for (let id = next.shift(); id !== undefined; id = next.shift()) {
        const track = this.tracks.get(id);
        if (track) {
          try {
            const { analysis, waveform, duration } = await this.loader.analyse(track, track.analysis?.grid.beatsPerBar ?? 4);
            await this.bridge.call('saveTracks', [track]);
            await this.bridge.call('saveWaveform', id, waveform);
            this.outdated.delete(id);
            this.update(id, { analysis, duration });
          } catch (error) {
            this.outdated.delete(id);
            if (keep) { done++; report(); continue; }
            this.problems.push(error instanceof Error ? error.message : String(error));
            this.tracks.delete(id);
            await this.bridge.call('removeTracks', [id]);
          }
        }
        done++;
        report();
      }
    };
    await Promise.all([one(), one(), one()]);
    await this.flush();
    this.busy = null;
    this.emit();
  }

  async remove(ids: string[]): Promise<void> {
    for (const id of ids) { this.tracks.delete(id); this.index.delete(id); this.dirty.delete(id); }
    this.lists = this.lists.map((l) => ({ ...l, trackIds: l.trackIds.filter((t) => !ids.includes(t)) }));
    await this.bridge.call('removeTracks', ids);
    await this.saveLists(this.lists);
  }

  async saveLists(lists: TrackList[]): Promise<void> {
    this.lists = lists;
    this.emit();
    await this.bridge.call('saveLists', lists);
  }

  addList(name: string, kind: TrackList['kind'], rule = ''): TrackList {
    const list: TrackList = { id: crypto.randomUUID(), name, kind, trackIds: [], rule };
    void this.saveLists([...this.lists, list]);
    return list;
  }

  addToList(listId: string, ids: string[]): void {
    void this.saveLists(this.lists.map((l) => (l.id === listId ? { ...l, trackIds: [...l.trackIds, ...ids.filter((id) => !l.trackIds.includes(id))] } : l)));
  }

  removeFromList(listId: string, id: string): void {
    void this.saveLists(this.lists.map((l) => (l.id === listId ? { ...l, trackIds: l.trackIds.filter((t) => t !== id) } : l)));
  }

  moveInList(listId: string, id: string, by: number): void {
    void this.saveLists(this.lists.map((l) => {
      if (l.id !== listId) return l;
      const from = l.trackIds.indexOf(id);
      const to = Math.max(0, Math.min(l.trackIds.length - 1, from + by));
      const trackIds = l.trackIds.filter((t) => t !== id);
      trackIds.splice(to, 0, id);
      return { ...l, trackIds };
    }));
  }
}
