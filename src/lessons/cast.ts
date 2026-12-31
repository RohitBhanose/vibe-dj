import { unfit, type Library } from '@/desk/library';
import { gainToDb, trimGain, trimKnob } from '@/shared/curves';
import type { DeckSongs } from '@/shared/model';
import { OWN } from '@/shared/tuning';
import { DECKS, other, type DeckId, type Track } from '@/shared/types';
import type { Drill } from './types';

export const practiceId = (slug: string): string => `practice-${slug}`;

const apart = (a: number, b: number): number => Math.abs(a / b - 1);

export interface CastRules {
  /** How far the tempos of two songs may lie apart, as a share, when the app fills a part by itself. */
  limit: number;
  /** One song is enough, so it needs no partner near its tempo. */
  alone: boolean;
  /** A slow and a fast song that should not match. */
  far?: [slow: string, fast: string] | undefined;
  /** The most beats a minute a song should have, when the app picks it. */
  calm?: number | undefined;
}

/** Why a song cannot play a part in the drills, or null when it can. A practice song always can. */
export const barred = (track: Track): string | null => (track.source.startsWith('practice:') ? null : unfit(track));

/** Stems made by the separator. In a rough split the band leaks into the voice, so nobody can tell where the voice is. */
export const stemmed = (library: Library, id: string): boolean => (library.stems.ready[id] ?? 'rough') !== 'rough';
/** The player's own songs that can play a part which needs stems. */
export const withStems = (library: Library): Track[] => library.usable.filter((t) => stemmed(library, t.id));

/** Why the drill plays practice songs beside the player's own, and the way out. Nothing once it no longer does. */
export function practiceNote(drill: Drill, library: Library): string | undefined {
  const { practice } = drill;
  if (!practice?.stems) return practice?.why;
  if (withStems(library).length >= practice.stems.length) return undefined;
  return library.stems.engine.kind === 'rough' ? 'It plays practice songs, as a rough split cannot tell where the voice is. The README tells how to get real stems.' : practice.why;
}

/**
 * The songs to take apart so that this drill can play the player's own: the ones they put on its decks, or else a few from their list or
 * their collection that are close in tempo, because two of them may have to run together and not every song has a voice.
 */
export function toSplit(drill: Drill, library: Library, { deckSongs, songsFrom }: { deckSongs: DeckSongs; songsFrom: string | null }): string[] {
  const parts = drill.practice?.stems;
  if (!parts || library.stems.engine.kind === 'rough') return [];
  const bare = (songs: (Track | undefined)[]): Track[] => songs.flatMap((t) => (t && !t.source.startsWith('practice:') && barred(t) === null && !stemmed(library, t.id) ? [t] : []));
  const wished = bare(parts.map((deck) => library.get(deckSongs[deck] ?? '')));
  if (wished.length > 0) return wished.map((t) => t.id);
  if (withStems(library).length >= parts.length) return [];
  const listed = bare(library.lists.some((l) => l.id === songsFrom) ? library.view(songsFrom, '', 'order', false) : []);
  const pool = listed.length > 0 ? listed : bare(library.usable);
  const lead = (withStems(library)[0] ?? pool[0])?.analysis?.grid.bpm ?? 0;
  return pool.sort((a, b) => apart(a.analysis!.grid.bpm, lead) - apart(b.analysis!.grid.bpm, lead)).slice(0, OWN.split).map((t) => t.id);
}

/**
 * The drills are written for the practice songs. The player's own take their places, each as loud as the song it stands in for.
 * What the player put on the decks comes first, then the list they chose, in its order. Only what they leave open is
 * filled by the app, with songs that are close enough in tempo.
 */
export class Cast {
  private group: Track[] | null = null;
  private readonly roles = new Map<string, string>();
  private readonly lost = new Set<string>();
  private readonly begun = new Set<DeckId>();
  /** The songs that could play a part with stems, and the one that does and sets the tempo for the rest. */
  private sung: Track[] = [];
  private leader: Track | null = null;

  constructor(private readonly library: Library, private readonly random: () => number, private readonly rules: CastRules, private readonly wish: { decks: DeckSongs; from: string | null } = { decks: [null, null], from: null }) {}

  /** The song that plays this part. `beside` is the one on the other deck, which is never put on twice. */
  id(slug: string, deck: DeckId, beside: string | null): string {
    const { roles, begun } = this;
    const known = roles.get(slug);
    const wished = begun.has(deck) ? null : this.wished(deck);
    begun.add(deck);
    if (wished && wished.id !== beside) { roles.set(slug, wished.id); return wished.id; }
    if (known && known !== beside) return known;
    this.group ??= this.rules.far ? this.spread(this.rules.far, slug) : this.gather();
    const { group } = this;
    if (group.length === 0) return practiceId(slug);
    const role = roles.get(slug);
    if (role && role !== beside) return role;
    const taken = new Set([...roles.values(), ...DECKS.filter((d) => !begun.has(d)).flatMap((d) => this.wished(d)?.id ?? [])]);
    const free = group.filter((t) => t.id !== beside);
    const song = free.find((t) => !taken.has(t.id)) ?? free[roles.size % Math.max(1, free.length)];
    const id = song?.id ?? this.partner(group[0]!)?.id ?? practiceId(slug);
    roles.set(slug, id);
    return id;
  }

  /** What the player put on this deck before the drill, when the drill can be played with it. */
  private wished(deck: DeckId): Track | null {
    const id = this.wish.decks[deck];
    const track = id === null ? undefined : this.library.get(id);
    return track && this.can(track) ? track : null;
  }

  private can(track: Track): boolean { return !this.lost.has(track.id) && barred(track) === null; }

  /**
   * The player's songs for a part that needs stems, best first: the one that played it before, what they put on this deck, their list,
   * then the rest. Beside a song of theirs, the app only adds ones close to it in tempo. `beside` is the song on the other deck.
   */
  stemmedFor(slug: string, deck: DeckId, beside: string | null): Track[] {
    const role = this.library.get(this.roles.get(slug) ?? '');
    const theirs = beside === null ? undefined : this.library.get(beside);
    const bpm = theirs && !theirs.source.startsWith('practice:') ? theirs.analysis?.grid.bpm : undefined;
    const near = (a: Track, b: number): boolean => apart(a.analysis!.grid.bpm, b) <= this.rules.limit;
    let rest = this.mixed(this.songs.filter((t) => stemmed(this.library, t.id)));
    if (bpm !== undefined) rest = rest.filter((t) => near(t, bpm));
    else {
      // Songs that have company in tempo come first, so that a second one can join them.
      const company = (t: Track): number => (rest.some((o) => o !== t && near(o, t.analysis!.grid.bpm)) ? 0 : this.partner(t) ? 1 : 2);
      rest.sort((a, b) => company(a) - company(b));
    }
    const kept = this.wished(other(deck))?.id;
    const all = [role, this.wished(deck), ...this.list(), ...rest].flatMap((t) => t ?? []);
    this.sung = [...new Set(all)].filter((t) => stemmed(this.library, t.id) && this.can(t) && t.id !== beside && t.id !== kept);
    return this.sung;
  }

  /** This song plays the part, and what the app adds after it follows its tempo. */
  take(slug: string, id: string): void {
    this.roles.set(slug, id);
    this.leader = this.library.get(id) ?? null;
  }
  /** It could not play it after all. */
  leave(slug: string): void { this.roles.delete(slug); this.leader = null; }

  /** The practice song nearest in tempo to this one. */
  nearest(id: string): string | null {
    const song = this.library.get(id);
    return song?.analysis ? this.partner(song)?.id ?? null : null;
  }

  /** The songs of the list the player chose, in their order. */
  private list(): Track[] {
    const { from } = this.wish;
    if (from === null || !this.library.lists.some((l) => l.id === from)) return [];
    return this.library.view(from, '', 'order', false).filter((t) => t.analysis && this.can(t));
  }

  /** The Gain that makes a song of the player's as loud as the practice song would be here. */
  gain(slug: string, id: string, knob: number | undefined): number | undefined {
    const loudness = this.library.get(id)?.analysis?.loudness;
    if (id === practiceId(slug) || loudness === undefined) return knob;
    return trimKnob(this.model(slug) - loudness - this.headroom() + (knob === undefined ? 0 : gainToDb(trimGain(knob))));
  }

  private model(slug: string): number { return this.library.get(practiceId(slug))?.analysis?.loudness ?? OWN.loudness; }

  /** By how much all songs step back, so that the quietest of them can be as loud as the others and still keep the room above it that a practice song has. */
  private headroom(): number {
    const loudest = Math.max(OWN.loudness, ...[...this.library.tracks.values()].flatMap((t) => (t.source.startsWith('practice:') && t.analysis ? t.analysis.loudness : [])));
    const playing = [...this.sung, ...[...this.roles.values()].flatMap((id) => this.library.get(id) ?? []), ...DECKS.flatMap((d) => this.wished(d) ?? [])];
    const short = [...new Set([...this.group ?? [], ...playing])].filter((t) => t.analysis && !t.source.startsWith('practice:')).map((t) => loudest - t.analysis!.loudness + gainToDb(t.analysis!.peak / OWN.peak));
    return Math.min(OWN.headroom, Math.max(0, ...short));
  }

  /** A file that cannot be read any more. False when there is nothing to put in its place. */
  drop(id: string): boolean {
    if (id.startsWith('practice-')) return false;
    this.lost.add(id);
    this.group = null;
    for (const [slug, song] of this.roles) if (song === id) this.roles.delete(slug);
    return true;
  }

  private partner(song: Track): Track | undefined {
    const { bpm } = song.analysis!.grid;
    return [...this.library.tracks.values()].filter((t) => t.source.startsWith('practice:') && t.analysis?.grid.beatsPerBar === 4 && apart(t.analysis.grid.bpm, bpm) <= this.rules.limit)
      .sort((a, b) => apart(a.analysis!.grid.bpm, bpm) - apart(b.analysis!.grid.bpm, bpm))[0];
  }

  private get songs(): Track[] { return this.library.preferOwn ? this.library.usable.filter((t) => this.can(t)) : []; }

  /** One of the player's slowest songs and one of their fastest. When they put one there, the other is far from it. */
  private spread([slow, fast]: [string, string], asked: string): Track[] {
    const chosen = this.list();
    const songs = [...chosen.length > 1 ? chosen : this.songs].sort((a, b) => a.analysis!.grid.bpm - b.analysis!.grid.bpm);
    const given = DECKS.map((d) => this.wished(d)).find((t) => t?.analysis) ?? (chosen.length === 1 ? chosen[0] : undefined);
    if (given) {
      const away = (t: Track): number => apart(t.analysis!.grid.bpm, given.analysis!.grid.bpm);
      const other = songs.filter((t) => t !== given).sort((a, b) => away(b) - away(a))[0];
      this.roles.set(asked, other?.id ?? practiceId(asked));
      return [given];
    }
    if (songs.length === 0) return [];
    const put = (slug: string, id: string): void => { this.roles.set(slug, id); };
    if (songs.length === 1) {
      const { bpm } = songs[0]!.analysis!.grid;
      const model = (slug: string): number => this.library.get(practiceId(slug))?.analysis?.grid.bpm ?? 0;
      const isSlow = apart(bpm, model(fast)) > apart(bpm, model(slow));
      put(slow, isSlow ? songs[0]!.id : practiceId(slow));
      put(fast, isSlow ? practiceId(fast) : songs[0]!.id);
      return songs;
    }
    const some = Math.max(1, Math.floor(songs.length / 4));
    const pick = (from: Track[]): Track => from[Math.floor(this.random() * from.length)]!;
    const pair = [pick(songs.slice(0, some)), pick(songs.slice(-some))];
    put(slow, pair[0]!.id);
    put(fast, pair[1]!.id);
    return pair;
  }

  /** For a song that only keeps the beat: the player's slow ones, or the slowest they have when none is. */
  private slow(songs: Track[], ordered: boolean, most: number): Track[] {
    const taken = new Set(this.roles.values());
    const free = songs.filter((t) => !taken.has(t.id));
    const slow = free.filter((t) => t.analysis!.grid.bpm <= most);
    if (slow.length > 0) return ordered ? slow : this.mixed(slow);
    return free.sort((a, b) => a.analysis!.grid.bpm - b.analysis!.grid.bpm).slice(0, 1);
  }

  private gather(): Track[] {
    const chosen = this.list();
    const { calm } = this.rules;
    if (calm !== undefined) return this.slow(chosen.length > 0 ? chosen : this.songs, chosen.length > 0, calm);
    if (chosen.length > 1) {
      // Each drill goes on where the last one stopped. Songs of the list that suit the tempo of the first come next, still in the player's order.
      const from = this.library.turn++ % chosen.length;
      const order = [...chosen.slice(from), ...chosen.slice(0, from)];
      const lead = DECKS.map((d) => this.wished(d)).find((t) => t?.analysis) ?? order[0]!;
      const suits = (t: Track): boolean => apart(t.analysis!.grid.bpm, lead.analysis!.grid.bpm) <= this.rules.limit;
      return [...order.filter(suits), ...order.filter((t) => !suits(t))];
    }
    const songs = [...new Set([...chosen, ...this.songs])];
    if (songs.length === 0) return [];
    const bpm = (t: Track): number => t.analysis!.grid.bpm;
    // What the player put on a deck, or the only song of their list, leads. Otherwise any song that has enough company may lead, so that the drills do not always play the same ones.
    const own = this.leader ?? chosen[0] ?? DECKS.map((d) => this.wished(d)).find((t) => t?.analysis) ?? null;
    if (own) {
      const others = songs.filter((t) => t !== own);
      const close = others.filter((t) => apart(bpm(t), bpm(own)) <= this.rules.limit);
      const next = this.partner(own) ?? others.sort((a, b) => apart(bpm(a), bpm(own)) - apart(bpm(b), bpm(own)))[0];
      return [own, ...close.length > 0 ? this.mixed(close) : next ? [next] : []];
    }
    const company = this.company(songs);
    const most = Math.max(...company.values());
    let leads = songs.filter((t) => company.get(t)! >= Math.min(most, OWN.company));
    if (most === 0) leads = songs.filter((t) => this.rules.alone || this.partner(t));
    const lead = leads[Math.floor(this.random() * leads.length)];
    return lead ? [lead, ...this.mixed(songs.filter((t) => t !== lead && apart(bpm(t), bpm(lead)) <= this.rules.limit))] : [];
  }

  /** How many others are close to each song in tempo. A collection can hold thousands, so this walks along the sorted tempos once. */
  private company(songs: Track[]): Map<Track, number> {
    const sorted = [...songs].sort((a, b) => a.analysis!.grid.bpm - b.analysis!.grid.bpm);
    const bpms = sorted.map((t) => t.analysis!.grid.bpm);
    const { limit } = this.rules;
    let from = 0, to = 0;
    return new Map(sorted.map((t, i) => {
      const bpm = bpms[i]!;
      while (bpm - bpms[from]! > limit * bpm) from++;
      while (to < bpms.length && bpms[to]! - bpm <= limit * bpm) to++;
      return [t, to - from - 1];
    }));
  }

  private mixed(songs: Track[]): Track[] {
    const out = [...songs];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
    return out;
  }
}
