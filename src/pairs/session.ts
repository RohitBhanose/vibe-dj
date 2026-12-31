import type { Library } from '@/desk/library';
import { LOOKUP } from '@/shared/tuning';
import type { VibeBridge } from '@/shared/model';
import type { Track } from '@/shared/types';
import { allPairs, type Pair, type PairKind, type Song } from './match';
import { pickRecording } from './names';
import { playlistOf, readPasted } from './source';
import type { Facts, Step, Wanted } from './types';
import { familyOf, kindOf } from './vibe';

/** Where the songs come from: the box, or the player's own songs or one of their lists. */
export type From = { kind: 'pasted'; text: string } | { kind: 'mine'; list: string | null };

interface Entry { wanted: Wanted; track: Track | null; facts: Facts }

export const SPOTIFY_HELP = 'Spotify does not let other apps read a playlist from its link. Its songs work: open the playlist in the Spotify app for Windows, click one song, press Ctrl+A and then Ctrl+C, and paste here.';

/** One search for songs that go together. It lives as long as the window, so the player can try a pair and come back. */
export class Pairs {
  text = '';
  name = '';
  kind: PairKind = 'mix';
  /** The song whose partners are shown. */
  picked: string | null = null;
  problem: string | null = null;
  /** Said beside the result, such as that only a part of the playlist could be read. */
  notes: string[] = [];
  songs: Song[] = [];
  pairs: Pair[] = [];
  busy: { done: number; total: number } | null = null;
  /** Songs that have to be looked for one by one, which takes a while. */
  rare = 0;
  version = 0;
  private entries: Entry[] = [];
  private run = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly bridge: Pick<VibeBridge, 'call'>, private readonly library: Library, private readonly keyKnown: () => boolean) {}

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  changed(): void { this.version++; for (const l of this.listeners) l(); }
  set(change: Partial<Pick<Pairs, 'text' | 'kind' | 'picked'>>): void {
    // What was wrong with the old text says nothing about the new one.
    if (change.text !== undefined && change.text !== this.text) this.problem = null;
    Object.assign(this, change);
    this.changed();
  }

  /** Whether the box holds a YouTube link and the key for it is still missing. */
  get wantsKey(): boolean { return !this.keyKnown() && this.isYoutube; }
  get isYoutube(): boolean { const read = readPasted(this.text); return read.kind === 'link' && read.service === 'youtube'; }

  stop(): void { this.run++; this.busy = null; this.changed(); }

  async find(from: From): Promise<void> {
    const run = ++this.run;
    Object.assign(this, { problem: null, notes: [], picked: null, rare: 0 });
    const fail = (problem: string): void => { this.problem = problem; this.busy = null; this.changed(); };
    let wanted: Wanted[];
    let tracks: Track[] | null = null;
    let name: string;
    if (from.kind === 'mine') {
      tracks = this.library.view(from.list ?? 'mine', '', 'order', false).filter((t) => !t.source.startsWith('practice:'));
      if (tracks.length === 0) { fail('There are no songs of yours here yet. Add songs first, or paste a playlist.'); return; }
      if (tracks.length > LOOKUP.songs) { this.notes.push(`Only the first ${LOOKUP.songs} of ${tracks.length} songs are compared.`); tracks = tracks.slice(0, LOOKUP.songs); }
      wanted = tracks.map((t) => ({ title: t.title, artist: t.artist, seconds: t.duration || null }));
      name = this.library.lists.find((l) => l.id === from.list)?.name ?? 'My songs';
    } else {
      const read = readPasted(from.text);
      if (from.text.trim() === '') { fail('Paste a link or some songs first.'); return; }
      if (read.kind === 'link') {
        if (read.service === 'spotify') { fail(SPOTIFY_HELP); return; }
        if (!playlistOf(read.link)?.id && read.service === 'other') { fail('Links from this service cannot be read. Paste the songs instead, one to a line, such as "Kesariya - Arijit Singh".'); return; }
        this.busy = { done: 0, total: 0 };
        this.changed();
        const list = await this.bridge.call('readPlaylist', read.link);
        if (run !== this.run) return;
        if ('error' in list) { fail(list.error); return; }
        ({ name, songs: wanted } = list);
        if (list.of !== null) this.notes.push(`Only the first ${wanted.length} of ${list.of} songs could be read.`);
      } else {
        wanted = read.songs;
        name = 'Pasted songs';
        if (read.skipped > 0) this.notes.push(read.skipped === 1 ? 'One line held no song and was left out.' : `${read.skipped} lines held no song and were left out.`);
      }
    }
    if (wanted.length < 2) { fail('It takes at least two songs to make a pair.'); return; }
    this.name = name;
    this.entries = wanted.map((w, i) => { const track = tracks?.[i] ?? this.own(w); return { wanted: track && familyOf(track.genre) ? { ...w, tagged: true } : w, track, facts: {} }; });
    this.busy = { done: 0, total: wanted.length };
    this.weigh();
    const down = await this.lookUp(run);
    if (run !== this.run) return;
    if (down.has('sound')) this.notes.push('ReccoBeats, which knows tempo, key and mood, does not answer just now. Press Find pairs again later to fill the gaps.');
    if (down.has('genres')) this.notes.push('The song search of Apple, which knows the genres, does not answer just now. Check your internet connection and press Find pairs again.');
    this.busy = null;
    this.changed();
  }

  /** Ask for everything in batches, the quick questions first. The pairs grow with every answer. */
  private async lookUp(run: number): Promise<Set<string>> {
    const down = new Set<string>();
    const settled = new Map<Entry, Set<string>>(this.entries.map((e) => [e, new Set()]));
    let first = true;
    const ask = async (entries: Entry[], step: Step, size: number, ends: string[]): Promise<void> => {
      for (let at = 0; at < entries.length && run === this.run; at += size) {
        const part = entries.slice(at, at + size);
        const start = first;
        first = false;
        try {
          const answer = await this.bridge.call('songFacts', part.map((e) => e.wanted), step, start);
          if (run !== this.run) return;
          part.forEach((e, i) => this.learn(e, answer.facts[i] ?? {}));
          for (const d of answer.down) down.add(d);
        } catch { if (run !== this.run) return; down.add(step === 'genres' ? 'genres' : 'sound'); }
        for (const e of part) for (const end of ends) settled.get(e)!.add(end);
        this.busy = { done: Math.floor([...settled.values()].reduce((sum, s) => sum + s.size, 0) / 2), total: this.entries.length };
        this.weigh();
      }
    };
    const { chunk } = LOOKUP;
    const { entries } = this;
    // Songs copied in Spotify are only numbers until somebody says their names.
    await ask(entries.filter((e) => e.wanted.spotify), 'names', chunk.names, []);
    const unnamed = entries.filter((e) => !e.wanted.title);
    for (const e of unnamed) settled.set(e, new Set(['genres', 'sound']));
    const named = entries.filter((e) => e.wanted.title);
    const bare = named.filter((e) => !e.wanted.artist);
    const sound = async (part: Entry[]): Promise<void> => {
      const open = (): Entry[] => part.filter((e) => e.facts.sound === undefined);
      for (const e of part) if (e.facts.sound !== undefined) settled.get(e)!.add('sound');
      await ask(open(), 'sound', chunk.sound, []);
      for (const e of part) if (e.facts.sound !== undefined) settled.get(e)!.add('sound');
      this.rare = open().length;
      await ask(open(), 'search', chunk.search, ['sound']);
    };
    const genres = (part: Entry[]): Promise<void> => ask(part, 'genres', part.every((e) => e.wanted.apple || e.wanted.tagged) ? chunk.numbered : chunk.genres, ['genres']);
    // A title without an artist gets one from the search for its genre, and only then can its tempo be asked for.
    await Promise.all([genres(bare).then(() => genres(named.filter((e) => !bare.includes(e)))), sound(named.filter((e) => !bare.includes(e)))]);
    await sound(bare);
    return down;
  }

  private learn(e: Entry, facts: Facts): void {
    // Two questions about one song can cross, so an answer never takes away what another one brought.
    for (const [name, value] of Object.entries(facts)) if (value !== undefined && value !== '') Object.assign(e.facts, { [name]: value });
    // The service knows which half is the title.
    const round = e.facts.title !== undefined && e.facts.title === e.wanted.artist && e.facts.artist === e.wanted.title;
    const title = (round ? '' : e.wanted.title) || e.facts.title, artist = (round ? '' : e.wanted.artist) || e.facts.artist;
    if (title !== e.wanted.title || artist !== e.wanted.artist) { e.wanted = { ...e.wanted, title: title ?? '', artist: artist ?? '' }; e.track ??= this.own(e.wanted); }
  }

  /** The player's file of a song, when they have the same recording. */
  private own(w: Wanted): Track | null {
    if (!w.title) return null;
    const mine = [...this.library.tracks.values()].filter((t) => !t.source.startsWith('practice:') && !t.missing).map((t) => ({ title: t.title, artist: t.artist, seconds: t.duration, track: t }));
    return pickRecording(w, mine)?.track ?? null;
  }

  /** Compare everything that is known by now. */
  private weigh(): void {
    this.songs = this.entries.map(({ wanted, track, facts }, i): Song => {
      const { analysis } = track ?? {};
      const measured = analysis && (analysis.sure !== false || track!.gridChecked) ? analysis : null;
      const genres = [...(track?.genre ? [track.genre] : []), ...(facts.genres ?? [])];
      return {
        id: String(i), title: wanted.title || facts.title || 'Unknown song', artist: wanted.artist || facts.artist || '', file: track?.id ?? null,
        bpm: measured?.grid.bpm ?? facts.sound?.bpm ?? null, key: measured?.key ?? facts.sound?.key ?? null,
        kind: kindOf(wanted.title, genres), vibe: facts.sound?.vibe ?? null, told: measured === null,
      };
    });
    this.pairs = allPairs(this.songs);
    this.changed();
  }
}
