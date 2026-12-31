import { mod, simpleGrid } from '@/shared/music';
import { BEAT } from '@/shared/tuning';
import type { BeatsPerBar, Grid, GridAnchor } from '@/shared/types';
import { onsets, type Onsets } from './onset';
import { flux, followBeat, tempoPath, type Flux, type Stretch } from './pulse';

/** Filters and smoothing report a hit this much after it starts. Measured on the practice tracks. */
const ONSET_LAG = 0.0042;

const at = (data: Float32Array, position: number): number => {
  const i = Math.floor(position);
  const f = position - i;
  return i < 0 || i + 1 >= data.length ? 0 : data[i]! * (1 - f) + data[i + 1]! * f;
};

/** Beats as places in the envelope, in frames. They need not be evenly spaced. */
type Beats = readonly number[];
const moved = (beats: Beats, by: number): number[] => beats.map((t) => t + by);
/** The points halfway between the beats. */
const between = (beats: Beats): number[] => beats.slice(0, -1).map((t, i) => (t + beats[i + 1]!) / 2);

const top = (data: Float32Array, t: number, reach: number): number => {
  let best = 0;
  for (let k = -reach; k <= reach; k++) best = Math.max(best, data[Math.round(t) + k] ?? 0);
  return best;
};

/**
 * Off-beat hats and pushed kicks can look as strong as the beat itself, above all in hip-hop. What gives the beat
 * away is the backbeat: on the beat, kick and snare take turns, and halfway between two beats nothing does.
 * Both cues together: how strong the hits are, and whether they behave like a beat. Neither is enough alone.
 */
function beatScore(o: Onsets, beats: Beats): number {
  const { low, high, all } = rises(o);
  const lows = [0, 0], highs = [0, 0];
  let total = 0, sum = 0;
  beats.forEach((t, n) => {
    total += top(all, t, 4);
    lows[n % 2]! += top(low, t, 4);
    highs[n % 2]! += top(high, t, 4);
    sum += Math.max(at(o.strength, t - 1), at(o.strength, t), at(o.strength, t + 1));
  });
  return ((total + 2 * Math.abs(highs[0]! - highs[1]!) + 2 * Math.abs(lows[0]! - lows[1]!)) / Math.max(1, beats.length)) * Math.sqrt(sum);
}

const riseCache = new WeakMap<Onsets, { low: Float32Array; high: Float32Array; all: Float32Array }>();
/** Rise of the level itself, not of its logarithm, in each band. */
function rises(o: Onsets): { low: Float32Array; high: Float32Array; all: Float32Array } {
  let found = riseCache.get(o);
  if (!found) {
    const rise = (energy: (k: number) => number): Float32Array => {
      const level = new Float32Array(o.allEnergy.length);
      let smooth = 0;
      for (let k = 0; k < level.length; k++) { smooth += (energy(k) - smooth) * 0.35; level[k] = Math.sqrt(smooth); }
      return level.map((v, k) => (k < 3 ? 0 : Math.max(0, v - level[k - 3]!)));
    };
    found = {
      low: rise((k) => o.lowEnergy[k]!),
      high: rise((k) => Math.max(0, o.allEnergy[k]! - o.lowEnergy[k]!)),
      all: rise((k) => o.allEnergy[k]!),
    };
    riseCache.set(o, found);
  }
  return found;
}

/** Move all beats together, by a few frames at the most, to where the hits begin. */
function onTheHits(data: Float32Array, beats: Beats): number[] {
  const sum = (d: number): number => { let s = 0; for (const t of beats) s += at(data, t + d); return s; };
  const smooth = (d: number): number => sum(d - 1) * 0.5 + sum(d) + sum(d + 1) * 0.5;
  let best = 0;
  for (let d = -7; d <= 7; d++) if (smooth(d) > smooth(best)) best = d;
  const [a, m, c] = [smooth(best - 1), smooth(best), smooth(best + 1)];
  return moved(beats, best + (a - 2 * m + c === 0 ? 0 : (0.5 * (a - c)) / (a - 2 * m + c)));
}

/** Phrases begin on a bar line, so the beat where the energy changes most tells where the bars start. */
function barStart(o: Onsets, f: Flux, places: Beats, beatsPerBar: number): number {
  const beats = places.length - 1;
  if (beats < beatsPerBar * 2) return 0;
  const level = (data: Float32Array, b: number): number => {
    let sum = 0;
    const from = Math.max(0, Math.round(places[b]!));
    const to = Math.min(data.length, Math.round(places[b + 1]!));
    for (let i = from; i < to; i++) sum += data[i]!;
    return sum / Math.max(1, to - from);
  };
  const low = Array.from({ length: beats }, (_, b) => level(o.lowEnergy, b));
  const all = Array.from({ length: beats }, (_, b) => level(o.allEnergy, b));
  const mean = (data: number[], from: number, to: number): number => {
    let sum = 0, n = 0;
    for (let i = Math.max(0, from); i < Math.min(data.length, to); i++) { sum += data[i]!; n++; }
    return n ? sum / n : 0;
  };
  const lowMean = mean(low, 0, beats) || 1;
  const allMean = mean(all, 0, beats) || 1;
  // Whole bars, at least 8 beats, so that the pattern inside a bar cancels out.
  const span = beatsPerBar * Math.ceil(8 / beatsPerBar);
  const change = low.map((_, b) => (b < span || b > beats - span ? 0
    : Math.abs(mean(low, b, b + span) - mean(low, b - span, b)) / lowMean + Math.abs(mean(all, b, b + span) - mean(all, b - span, b)) / allMean));
  const limit = [...change].sort((a, b) => a - b)[Math.floor(change.length * 0.975)] ?? 0;
  const votes = new Array<number>(beatsPerBar).fill(0);
  change.forEach((c, b) => {
    if (c < limit || c === 0 || c < (change[b - 1] ?? 0) || c < (change[b + 1] ?? 0)) return;
    // Next to a silent beat two neighbours tie. Let both have the vote, and the low hits below decide.
    for (const n of [b - 1, b, b + 1]) if ((change[n] ?? 0) >= c * 0.97) votes[mod(n, beatsPerBar)]! += c;
  });
  // A small extra vote for the strongest low hit of the bar.
  const hits = new Array<number>(beatsPerBar).fill(0);
  for (let b = 0; b < beats; b++) {
    let top = 0;
    for (let d = -3; d <= 3; d++) top = Math.max(top, at(o.low, places[b]! + d));
    hits[mod(b, beatsPerBar)]! += top;
  }
  const total = votes.reduce((a, b) => a + b, 0) || 1;
  const topHit = Math.max(...hits) || 1;
  const score = votes.map((v, i) => v / total + 0.15 * (hits[i]! / topHit));
  if (beatsPerBar === 4) backbeat(f, places.map((p) => p / o.rate - ONSET_LAG)).forEach((v, i) => { score[i]! += v; });
  return score.indexOf(Math.max(...score));
}

/**
 * The snare is the signpost of a bar. It falls on 2 and 4, or in half time on 3 alone, and never on the one.
 * Returns what it says about each beat being the first. Nothing where no snare stands out, as with a dhol.
 */
function backbeat(f: Flux, times: Beats): number[] {
  const reach = Math.round(0.04 * f.rate);
  const hits: number[][] = [[], [], [], []];
  times.forEach((t, b) => { const hit = top(f.snare, ((t + ONSET_LAG) - f.lag) * f.rate, reach); if (hit > 0) hits[b % 4]!.push(hit); });
  // The middle of all bars, so that a scream or a crash does not count for more than a snare.
  const h = hits.map((v) => v.sort((a, b) => a - b)[v.length >> 1] ?? 0);
  const mean = h.reduce((a, b) => a + b, 0) / 4 || 1;
  const order = [0, 1, 2, 3].sort((a, b) => h[b]! - h[a]!);
  const [a, b, c] = [order[0]!, order[1]!, order[2]!];
  // Beside a lone snare on 3 the click of a loud kick on the one is no second snare.
  if (Math.abs(a - b) === 2 && h[b]! > BEAT.snare * h[c]! && h[b]! > BEAT.pair * h[a]!) return h.map((_, i) => (i % 2 === a % 2 ? 0 : 1.5));
  if (h[a]! > 1.5 * mean && h[a]! > BEAT.snare * h[b]!) return h.map((_, i) => (i === (a + 2) % 4 ? 1.5 : 0));
  return [0, 0, 0, 0];
}

interface Line { bpm: number; first: number }

/** The one steady tempo that fits these beats best, by weight. Beats in seconds. */
function steady(times: Beats, heard: ArrayLike<number>): Line {
  let w = 0, n = 0, t = 0;
  times.forEach((v, i) => { const h = heard[i]! + 1e-4; w += h; n += h * i; t += h * v; });
  n /= w; t /= w;
  let nn = 0, nt = 0;
  times.forEach((v, i) => { const h = heard[i]! + 1e-4; nn += h * (i - n) ** 2; nt += h * (i - n) * (v - t); });
  let beat = nn > 0 ? nt / nn : 0.5;
  // A producer types a whole number. Take it when the song cannot tell the difference.
  const whole = 60 / Math.round(60 / beat);
  const reach = Math.max(...times.map((_, i) => (heard[i]! > 0.3 ? Math.abs(i - n) : 0)));
  if (Math.abs(whole - beat) * reach < BEAT.same) beat = whole;
  return { bpm: 60 / beat, first: t - n * beat };
}

/** How much of the music begins on these beats. */
function strength(o: Onsets, times: Beats, heard: ArrayLike<number>): number {
  let sum = 0;
  times.forEach((t, i) => { const p = (t + ONSET_LAG) * o.rate; sum += heard[i]! * (at(o.strength, p - 1) + 2 * at(o.strength, p) + at(o.strength, p + 1)); });
  return sum;
}

/** The fewest pins that keep every beat within a few thousandths of a second of where it is. */
function pins(times: Beats, heard: ArrayLike<number>): number[] {
  const known = times.flatMap((_, i) => (heard[i]! > 0.3 || i === 0 || i === times.length - 1 ? [i] : []));
  const keep = new Set([0, times.length - 1]);
  const split = (a: number, b: number): void => {
    let worst = 0, who = -1;
    for (let k = a + 1; k < b; k++) {
      const i = known[k]!, p = known[a]!, q = known[b]!;
      const off = Math.abs(times[i]! - times[p]! - ((times[q]! - times[p]!) * (i - p)) / (q - p));
      if (off > worst) { worst = off; who = k; }
    }
    if (worst > BEAT.pin) { keep.add(known[who]!); split(a, who); split(who, b); }
  };
  split(0, known.length - 1);
  return [...keep].sort((a, b) => a - b);
}

export interface TempoResult { grid: Grid; /** Played by hand: the tempo moves, and the grid moves with it. */ drifts: boolean; /** How clearly the beat can be heard, 1 is chance. */ hold: number }

/** One stretch of the song with its bars. `times[bar]` is the first beat of a bar. */
interface Part { times: number[]; heard: number[]; bar: number; line: Line | null; weight: number }

/** What somebody tapped along to the song: the tempo, and the time of one of the beats. */
export interface Near { bpm: number; time: number }

/** The fewest beats on either side of a cut of half a beat, and of the check right beside it. */
const SIDE = 48, NEAR = 24;

/**
 * A cut of about half a beat leaves the hats where they were, so the beat seems to run on while it has moved to the
 * off-beat. The snare gives it away: it always falls on the beat. Returns the beat from which on it has changed sides, or 0.
 */
function turnsOver(f: Flux, times: Beats, heard: ArrayLike<number>): number {
  const others = between(times);
  if (others.length < SIDE * 2) return 0;
  const reach = Math.round(0.03 * f.rate);
  const hit = (t: number): number => top(f.snare, (t + ONSET_LAG - f.lag) * f.rate, reach);
  const hits = others.map((t, i) => (heard[i]! > 0.3 ? [hit(times[i]!), hit(t)] as const : [0, 0] as const));
  const [on, off] = [[0], [0]];
  hits.forEach(([x, y], i) => { on.push(on[i]! + x); off.push(off[i]! + y); });
  // Where no snare plays there is nothing to tell, so both sides start with a share of what is usual in this song.
  const usual = (0.1 * (on[others.length]! + off[others.length]!)) / others.length + 1e-9;
  const ratio = (from: number, to: number): number => Math.log((on[to]! - on[from]! + usual * (to - from)) / (off[to]! - off[from]! + usual * (to - from)));
  let best = 0, who = 0;
  for (let k = SIDE; k <= others.length - SIDE; k++) {
    const sides = [ratio(0, k), ratio(k, others.length), ratio(k - NEAR, k), ratio(k, k + NEAR)] as const;
    const sign = Math.sign(sides[0]);
    const weakest = Math.min(sides[0] * sign, -sides[1] * sign, sides[2] * sign, -sides[3] * sign);
    if (weakest > best) { best = weakest; who = k; }
  }
  if (best < Math.log(BEAT.turn)) return 0;
  // Then to the very beat: up to here the snares were on one side, from here on they are on the other.
  const sign = Math.sign(ratio(0, who));
  const lead = (k: number): number => sign * (on[k]! - off[k]!);
  let exact = who;
  for (let k = who - NEAR / 2; k <= who + NEAR / 2; k++) if (lead(k) > lead(exact)) exact = k;
  return exact;
}

/** Split where the beat turns over, each side with its own beats. */
function halves(o: Onsets, f: Flux, s: Stretch, toOnset: (frame: number) => number): Stretch[] {
  const turn = turnsOver(f, onTheHits(o.strength, [...s.beats].map(toOnset)).map((p) => p / o.rate - ONSET_LAG), s.heard);
  if (turn === 0) return [s];
  const side = (from: number, to: number): Stretch => ({ ...s, beats: s.beats.slice(from, to), heard: s.heard.slice(from, to), weight: (s.weight * (Math.min(to, s.beats.length) - from)) / s.beats.length });
  return [side(0, turn), side(turn, s.beats.length)];
}

function measure(o: Onsets, f: Flux, s: Stretch, toOnset: (frame: number) => number, beatsPerBar: number, near?: Near): Part {
  let beats = onTheHits(o.strength, [...s.beats].map(toOnset));
  // Only where something plays: hats that go on alone after the song tell nothing about the beat.
  const loud = (list: Beats): number[] => list.filter((_, i) => (s.heard[i] ?? 0) > 0.3);
  const others = onTheHits(o.strength, between(beats));
  const tapped = near ? (near.time + ONSET_LAG) * o.rate : -1;
  const away = (list: Beats): number => Math.min(...list.map((t) => Math.abs(t - tapped)));
  // The ear of somebody who taps along knows the beat from the off-beat better than any measure.
  const onOthers = near && tapped >= beats[0]! && tapped <= beats[beats.length - 1]! ? away(others) < away(beats) : beatScore(o, loud(others)) > beatScore(o, loud(beats)) * BEAT.offBeat;
  if (beats.length > 8 && onOthers) beats = [...others, others[others.length - 1]! + beats[beats.length - 1]! - beats[beats.length - 2]!];
  const bar = barStart(o, f, beats, beatsPerBar);
  let times = beats.map((b) => b / o.rate - ONSET_LAG);
  const heard = times.map((_, i) => s.heard[Math.min(i, s.heard.length - 1)]!);
  // Following every beat always fits a little better, also when the difference is only noise.
  const line = straight(o, times, heard);
  if (line) times = times.map((_, i) => line.first + (i * 60) / line.bpm);
  return { times, heard, bar, line, weight: (s.weight / s.beats.length) * (times[times.length - 1]! - times[0]!) };
}

function straight(o: Onsets, times: Beats, heard: ArrayLike<number>): Line | null {
  const line = steady(times, heard);
  // The end of the song shows best whether the tempo is right, so it is tuned on the hits themselves.
  const laid = (l: Line): number[] => times.map((_, i) => l.first + (i * 60) / l.bpm);
  let best = strength(o, laid(line), heard), found = line;
  const middle = times.length / 2;
  for (let k = -6; k <= 6; k++) {
    const bpm = 60 / (60 / line.bpm + (k * 0.004) / Math.max(8, middle));
    const l = { bpm, first: line.first + middle * (60 / line.bpm - 60 / bpm) };
    const now = strength(o, laid(l), heard);
    if (now > best * 1.04) { best = now; found = l; }
  }
  const whole = Math.round(found.bpm);
  if (Math.abs(whole - found.bpm) < BEAT.whole) {
    for (let d = -4; d <= 4; d++) {
      const l = { bpm: whole, first: found.first + middle * (60 / found.bpm - 60 / whole) + d / o.rate };
      const now = strength(o, laid(l), heard);
      if (now > best * (found.bpm === whole ? 1 : 0.95)) { best = now; found = l; }
    }
  }
  return best >= strength(o, times, heard) * BEAT.steady ? found : null;
}

/** Two parts that a pause or a quiet passage has separated, although the beat goes on through it. */
function join(o: Onsets, a: Part, b: Part): Part | null {
  if (!a.line || !b.line) return null;
  const beat = 60 / a.line.bpm;
  const number = (b.times[0]! - a.line.first) / beat;
  const from = Math.round(number);
  if (from < a.times.length || Math.abs(a.line.bpm / b.line.bpm - 1) > 0.01) return null;
  const count = from + b.times.length;
  const times = Array.from({ length: count }, (_, i) => (i < a.times.length ? a.times[i]! : i >= from ? b.times[i - from]! : a.line!.first + i * beat));
  const heard = Array.from({ length: count }, (_, i) => (i < a.times.length ? a.heard[i]! : i >= from ? b.heard[i - from]! : 0));
  const line = straight(o, times, heard);
  if (!line) return null;
  const all = times.map((_, i) => line.first + (i * 60) / line.bpm);
  return { times: all, heard, line, weight: a.weight + b.weight, bar: a.weight >= b.weight ? a.bar : b.bar + from };
}

export function findTempo(mono: Float32Array, sampleRate: number, beatsPerBar: BeatsPerBar = 4, near?: Near): TempoResult {
  const o = onsets(mono, sampleRate);
  const nothing = { grid: simpleGrid(120, 0, beatsPerBar), drifts: false, hold: 1 };
  const f = flux(mono, sampleRate);
  if (f.data.length < f.rate * 4 || !o.strength.some((v) => v > 0)) return nothing;
  const stretches = followBeat(f, tempoPath(f, beatsPerBar, near?.bpm)).filter((s) => s.beats.length > beatsPerBar * 2);
  if (stretches.length === 0) return nothing;
  const toOnset = (frame: number): number => (frame / f.rate + f.lag) * o.rate;
  const parts: Part[] = [];
  for (const s of stretches.flatMap((x) => halves(o, f, x, toOnset))) {
    const part = measure(o, f, s, toOnset, beatsPerBar, near);
    const joined = parts.length > 0 ? join(o, parts[parts.length - 1]!, part) : null;
    if (joined) parts[parts.length - 1] = { ...joined, bar: mod(joined.bar, beatsPerBar) }; else parts.push(part);
  }
  const main = parts.reduce((a, b) => (b.weight > a.weight ? b : a));
  const middle = [...main.times.slice(1).map((t, i) => 60 / (t - main.times[i]!))].sort((a, b) => a - b);
  const bpm = main.line?.bpm ?? middle[middle.length >> 1]!;

  const anchors: GridAnchor[] = [];
  parts.forEach((whole) => {
    // Two parts may both claim the beats around a cut. The first one keeps them.
    const end = anchors[anchors.length - 1]?.time ?? -Infinity;
    const skip = Math.max(0, whole.times.findIndex((t) => t > end + 0.05));
    const p = { ...whole, times: whole.times.slice(skip), heard: whole.heard.slice(skip), bar: mod(whole.bar - skip, beatsPerBar) };
    if (p.times.length < 2) return;
    const beat = p.line ? 60 / p.line.bpm : p.times[1]! - p.times[0]!;
    // Count on from the part before, so that a cut in the song skips some beats and the bars still begin on 1.
    const before = anchors[anchors.length - 1];
    let number = -p.bar;
    if (before) {
      const gap = Math.max(1, before.beat + (p.times[0]! - before.time) / beat);
      number = Math.max(before.beat + 1, Math.round((gap + p.bar) / beatsPerBar) * beatsPerBar - p.bar);
      while (mod(number + p.bar, beatsPerBar) !== 0 || number <= before.beat) number++;
    }
    const last = p.times.length - 1;
    const kept = p.line ? (parts.length === 1 && p.line.bpm === bpm ? [0] : [0, last]) : pins(p.times, p.heard);
    for (const i of kept) anchors.push({ beat: number + i, time: p.times[i]!, ...(before && i === kept[0] ? { cut: true as const } : {}) });
  });
  // Beat 0 is the first bar line of the song. Before the first pin the tempo of the first part goes on.
  const first = anchors[0]!;
  const early = parts[0]!.line ? 60 / parts[0]!.line.bpm : 60 / bpm;
  let start = Math.ceil(first.beat / beatsPerBar) * beatsPerBar;
  while (first.time + (start - beatsPerBar - first.beat) * early >= -0.02) start -= beatsPerBar;
  const all = [...anchors];
  const opening: GridAnchor = { beat: start, time: first.time + (start - first.beat) * early };
  if (start <= first.beat || all.length === 1) { if (start !== first.beat) { if (all.length === 1) all.length = 0; all.unshift(opening); } }
  else if (start < all[1]!.beat) all[0] = opening;
  const grid: Grid = { bpm, beatsPerBar, anchors: all.map((a) => ({ ...a, beat: a.beat - start })) };
  const weight = stretches.reduce((sum, s) => sum + s.weight, 0) || 1;
  return { grid, drifts: parts.some((p) => !p.line && p.weight > main.weight * 0.2), hold: stretches.reduce((sum, s) => sum + s.hold * s.weight, 0) / weight };
}
