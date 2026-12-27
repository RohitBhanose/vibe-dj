import type { Library } from '@/desk/library';
import { gainToDb, trimGain, trimKnob } from '@/shared/curves';
import { OWN } from '@/shared/tuning';
import type { Track } from '@/shared/types';

export const practiceId = (slug: string): string => `practice-${slug}`;

const apart = (a: number, b: number): number => Math.abs(a / b - 1);

/**
 * The drills are written for the practice songs. Once he has brought his own, those take their places: songs with a
 * steady beat that are close enough in tempo, each as loud as the song it stands in for.
 */
export class Cast {
  private group: Track[] | null = null;
  private readonly roles = new Map<string, string>();
  private readonly lost = new Set<string>();

  /** `limit` is how far the tempos of two songs may lie apart, as a share. `far` names a slow and a fast song that should not match. */
  constructor(private readonly library: Library, private readonly random: () => number, private readonly limit: number, private readonly alone: boolean, private readonly far?: [slow: string, fast: string]) {}

  /** The song that plays this part. `beside` is the one on the other deck, which is never put on twice. */
  id(slug: string, beside: string | null): string {
    this.group ??= this.far ? this.spread(this.far) : this.gather();
    const { group, roles } = this;
    if (group.length === 0) return practiceId(slug);
    const known = roles.get(slug);
    if (known && known !== beside) return known;
    const taken = new Set(roles.values());
    const song = group.find((t) => t.id !== beside && !taken.has(t.id)) ?? group.filter((t) => t.id !== beside)[roles.size % Math.max(1, group.length - 1)];
    const id = song?.id ?? this.partner(group[0]!)?.id ?? practiceId(slug);
    roles.set(slug, id);
    return id;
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
    const short = (this.group ?? []).map((t) => loudest - t.analysis!.loudness + gainToDb(t.analysis!.peak / OWN.peak));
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
    return [...this.library.tracks.values()].filter((t) => t.source.startsWith('practice:') && t.analysis?.grid.beatsPerBar === 4 && apart(t.analysis.grid.bpm, bpm) <= this.limit)
      .sort((a, b) => apart(a.analysis!.grid.bpm, bpm) - apart(b.analysis!.grid.bpm, bpm))[0];
  }

  private get songs(): Track[] { return this.library.preferOwn ? this.library.usable.filter((t) => !this.lost.has(t.id)) : []; }

  /** One of his slowest songs and one of his fastest. */
  private spread([slow, fast]: [string, string]): Track[] {
    const songs = [...this.songs].sort((a, b) => a.analysis!.grid.bpm - b.analysis!.grid.bpm);
    if (songs.length === 0) return [];
    this.roles.clear();
    if (songs.length === 1) {
      const { bpm } = songs[0]!.analysis!.grid;
      const model = (slug: string): number => this.library.get(practiceId(slug))?.analysis?.grid.bpm ?? 0;
      const isSlow = apart(bpm, model(fast)) > apart(bpm, model(slow));
      this.roles.set(slow, isSlow ? songs[0]!.id : practiceId(slow)).set(fast, isSlow ? practiceId(fast) : songs[0]!.id);
      return songs;
    }
    const some = Math.max(1, Math.floor(songs.length / 4));
    const pick = (from: Track[]): Track => from[Math.floor(this.random() * from.length)]!;
    const pair = [pick(songs.slice(0, some)), pick(songs.slice(-some))];
    this.roles.set(slow, pair[0]!.id).set(fast, pair[1]!.id);
    return pair;
  }

  private gather(): Track[] {
    const { songs } = this;
    if (songs.length === 0) return [];
    const bpm = (t: Track): number => t.analysis!.grid.bpm;
    const near = songs.map((c) => songs.filter((t) => t !== c && apart(bpm(t), bpm(c)) <= this.limit));
    const most = Math.max(0, ...near.map((n) => n.length));
    // Any song that has enough company may lead, so that the drills do not always play the same ones.
    let leads = songs.filter((_, i) => near[i]!.length >= Math.min(most, OWN.company));
    if (most === 0) leads = songs.filter((t) => this.alone || this.partner(t));
    const lead = leads[Math.floor(this.random() * leads.length)];
    if (!lead) return [];
    const others = [...near[songs.indexOf(lead)]!];
    for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [others[i], others[j]] = [others[j]!, others[i]!]; }
    return [lead, ...others];
  }
}
