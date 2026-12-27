import { unfit, type Library } from '@/desk/library';
import { gainToDb, trimGain, trimKnob } from '@/shared/curves';
import type { DeckSongs } from '@/shared/model';
import { OWN } from '@/shared/tuning';
import { DECKS, type DeckId, type Track } from '@/shared/types';

export const practiceId = (slug: string): string => `practice-${slug}`;

const apart = (a: number, b: number): number => Math.abs(a / b - 1);

export interface CastRules {
  /** How far the tempos of two songs may lie apart, as a share, when the app fills a part by itself. */
  limit: number;
  /** One song is enough, so it needs no partner near its tempo. */
  alone: boolean;
  /** A slow and a fast song that should not match. */
  far?: [slow: string, fast: string] | undefined;
  /** What else a song of his must have to play a part here. */
  fits?: (track: Track) => boolean;
}

/** Why a song cannot play a part in the drills, or null when it can. A practice song always can. */
export const barred = (track: Track): string | null => (track.source.startsWith('practice:') ? null : unfit(track));

/**
 * The drills are written for the practice songs. His own take their places, each as loud as the song it stands in for.
 * What he put on the decks himself comes first, then the list he chose, in its order. Only what he leaves open is
 * filled by the app, with songs that are close enough in tempo.
 */
export class Cast {
  private group: Track[] | null = null;
  private readonly roles = new Map<string, string>();
  private readonly lost = new Set<string>();
  private readonly begun = new Set<DeckId>();

  constructor(private readonly library: Library, private readonly random: () => number, private readonly rules: CastRules, private readonly wish: { decks: DeckSongs; from: string | null } = { decks: [null, null], from: null }) {}

  /** The song that plays this part. `beside` is the one on the other deck, which is never put on twice. */
  id(slug: string, deck: DeckId, beside: string | null): string {
    const { roles, begun } = this;
    const known = roles.get(slug);
    const wished = begun.has(deck) ? null : this.wished(deck);
    begun.add(deck);
    if (wished && wished.id !== beside) { roles.set(slug, wished.id); return wished.id; }
    if (known && known !== beside) return known;
    this.group ??= this.rules.far && this.list().length === 0 ? this.spread(this.rules.far, slug) : this.gather();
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

  /** What he put on this deck before the drill, when the drill can be played with it. */
  private wished(deck: DeckId): Track | null {
    const id = this.wish.decks[deck];
    const track = id === null ? undefined : this.library.get(id);
    return track && this.can(track) ? track : null;
  }

  private can(track: Track): boolean { return !this.lost.has(track.id) && barred(track) === null && (this.rules.fits?.(track) ?? true); }

  /** The songs of the list he chose, in his order. Each drill goes on where the last one stopped. */
  private list(): Track[] {
    const { from } = this.wish;
    if (from === null || !this.library.lists.some((l) => l.id === from)) return [];
    return this.library.view(from, '', 'order', false).filter((t) => t.analysis && this.can(t));
  }

  /** The Gain that makes a song of his as loud as the practice song would be here. */
  gain(slug: string, id: string, knob: number | undefined): number | undefined {
    const loudness = this.library.get(id)?.analysis?.loudness;
    if (id === practiceId(slug) || loudness === undefined) return knob;
    return trimKnob(this.model(slug) - loudness - this.headroom() + (knob === undefined ? 0 : gainToDb(trimGain(knob))));
  }

  private model(slug: string): number { return this.library.get(practiceId(slug))?.analysis?.loudness ?? OWN.loudness; }

  /** By how much all songs step back, so that the quietest of them can be as loud as the others and still keep the room above it that a practice song has. */
  private headroom(): number {
    const loudest = Math.max(OWN.loudness, ...[...this.library.tracks.values()].flatMap((t) => (t.source.startsWith('practice:') && t.analysis ? t.analysis.loudness : [])));
    const playing = [...[...this.roles.values()].flatMap((id) => this.library.get(id) ?? []), ...DECKS.flatMap((d) => this.wished(d) ?? [])];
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

  /** One of his slowest songs and one of his fastest. When he put one there himself, the other is far from it. */
  private spread([slow, fast]: [string, string], asked: string): Track[] {
    const songs = [...this.songs].sort((a, b) => a.analysis!.grid.bpm - b.analysis!.grid.bpm);
    const given = DECKS.map((d) => this.wished(d)).find((t) => t?.analysis);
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

  private gather(): Track[] {
    const chosen = this.list();
    if (chosen.length > 1) { const from = this.library.turn++ % chosen.length; return [...chosen.slice(from), ...chosen.slice(0, from)]; }
    const songs = [...new Set([...chosen, ...this.songs])];
    if (songs.length === 0) return [];
    const bpm = (t: Track): number => t.analysis!.grid.bpm;
    const near = songs.map((c) => songs.filter((t) => t !== c && apart(bpm(t), bpm(c)) <= this.rules.limit));
    // What he put on a deck, or the only song of his list, leads. Otherwise any song that has enough company may lead, so that the drills do not always play the same ones.
    const own = chosen[0] ?? DECKS.map((d) => this.wished(d)).find((t) => t?.analysis) ?? null;
    if (own) {
      const others = songs.filter((t) => t !== own);
      const close = others.filter((t) => apart(bpm(t), bpm(own)) <= this.rules.limit);
      const next = this.partner(own) ?? others.sort((a, b) => apart(bpm(a), bpm(own)) - apart(bpm(b), bpm(own)))[0];
      return [own, ...close.length > 0 ? this.mixed(close) : next ? [next] : []];
    }
    const most = Math.max(0, ...near.map((n) => n.length));
    let leads = songs.filter((_, i) => near[i]!.length >= Math.min(most, OWN.company));
    if (most === 0) leads = songs.filter((t) => this.rules.alone || this.partner(t));
    const lead = leads[Math.floor(this.random() * leads.length)];
    return lead ? [lead, ...this.mixed(near[songs.indexOf(lead)]!)] : [];
  }

  private mixed(songs: Track[]): Track[] {
    const out = [...songs];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
    return out;
  }
}
