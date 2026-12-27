import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PRAISE, PROBLEMS } from '@/judge/coach';
import type { Noted } from '@/judge/mix-log';
import { ready, syncedBlend } from '@/lessons/bedroom';
import { DRILLS, GIGS } from '@/lessons/curriculum';
import { handBlend } from '@/lessons/ears';
import { gigRules } from '@/lessons/gigs';
import { cleanBlend } from '@/lessons/mixer';
import { other, SKILLS } from '@/shared/types';
import { crate, opening, playGig, type NightBot } from './night';
import { wobbly } from './rig';

/** Every form a sentence of this kind can take, with room for its numbers. */
const formsOf = (list: ((v: { n: string; m: string; name: string }) => string)[]): RegExp[] =>
  list.map((say) => new RegExp(`^${say({ n: '§', m: '§', name: '§' }).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('§', '(.+)')}$`, 'i'));
const said = (text: string, list: ((v: { n: string; m: string; name: string }) => string)[]): boolean => formsOf(list).some((form) => form.test(text));

/** What the sentence should be about, worked out here a second time from the numbers. */
function about({ scores, measures: m }: Noted, level: number): { kind: 'praise' } | { kind: 'problem'; keys: string[]; number: RegExp } {
  if (m.bars && m.bars[0] !== m.bars[1] && m.overlapBeats > 4) return { kind: 'problem', keys: ['bars'], number: new RegExp(`${m.bars[0]}|${m.bars[1]}`) };
  const known = SKILLS.filter((s) => scores[s] !== null);
  const low = Math.min(...known.map((s) => scores[s]!));
  if (low >= 85) return { kind: 'praise' };
  const keys = known.filter((s) => scores[s] === low).flatMap((s) => {
    // The nudge buttons and the tempo slider come with level 5. Until then he has Sync.
    if (level < 5 && (s === 'beatmatch' || s === 'tempo')) return `${s} by sync`;
    if (s === 'beatmatch') return m.signedMs! >= 0 ? 'beatmatch early' : 'beatmatch late';
    if (s === 'tempo') return m.tempoGap! > 0 ? 'tempo faster' : 'tempo slower';
    if (s === 'phrasing') return m.phraseBeats! > 0 ? 'phrasing early' : 'phrasing late';
    if (s === 'loudness') return m.loudnessDb! > 0 ? 'loudness louder' : 'loudness quieter';
    return s === 'bass' ? 'bass' : ['flow', 'abandoned'];
  });
  return { kind: 'problem', keys, number: /\d|half a beat|once|twice/ };
}

/** Sync on, but starts and levels are left to luck, so that every kind of remark comes up. */
const sloppy: NightBot = function* (h, run) {
  const songs = crate(run.random);
  yield* opening(h, songs.next().value);
  for (let i = 0; ; i++) {
    const from = h.s.room, to = other(from);
    yield* h.load(to, songs.next().value);
    yield* h.wait_(12 + run.random() * 9);
    // The good ones, in the way each night allows.
    if (i % 3 === 0) { if (run.gig.level < 4) yield* syncedBlend(h, 16); else if (h.s.controls.visible('1.sync')) yield* cleanBlend(h, 16); else yield* handBlend(h, 16); continue; }
    // By luck: some beats off the line, at its own tempo, now and then much too loud.
    yield ready(h);
    if (i % 3 === 1 && run.gig.level >= 4) yield* h.move(`${to + 1}.gain`, 0.5 + run.random() * 0.25, 0.3);
    yield* h.pressAt(`${to + 1}.play`, from, h.line(from, 4) + Math.floor(run.random() * 9) - 4 + run.random() * 0.3);
    yield* h.move('crossfader', 0.5, 2); yield* h.wait_(5 + run.random() * 6); yield* h.move('crossfader', h.side(to), 2); yield* h.wait_(1);
  }
};

describe('D6 the coach after every transition', () => {
  test.each([['gig-1', 3], ['gig-2', 8], ['gig-3', 21]] as const)('%s: one sentence each time, about the weakest thing, with its number', async (id, seed) => {
    const { run } = await playGig(id, sloppy, wobbly(25, seed), seed);
    const { transitions } = run.log;
    expect(transitions.length).toBeGreaterThanOrEqual(8);
    expect(run.log.timeline(0).transitions).toHaveLength(transitions.length);
    transitions.forEach((t, i) => {
      const what = about(t, run.gig.level);
      const list = what.kind === 'praise' ? Object.values(PRAISE).flat() : what.keys.flatMap((k) => PROBLEMS[k]!);
      expect(said(t.sentence, list), `${t.sentence} should be about ${JSON.stringify(what)} ${JSON.stringify(t.scores)}`).toBe(true);
      if (what.kind === 'problem') expect(t.sentence).toMatch(what.number);
      expect(t.sentence).not.toMatch(/undefined|NaN|null|Infinity/);
      if (run.gig.level < 5) expect(t.sentence).not.toMatch(/nudge|tempo slider|preview ear|PFL|\bloop\b/i);
      expect(t.sentence).not.toBe(transitions[i - 1]?.sentence);
    });
    // Rough mixes and good ones are both in there, so both kinds of sentence were checked.
    expect(new Set(transitions.map((t) => about(t, run.gig.level).kind)).size).toBe(2);
  });
});

describe('D7 the choice of songs', () => {
  const root = join(import.meta.dirname, '../../src');
  test('nothing that judges a mix ever reads what kind of song it is', () => {
    for (const file of readdirSync(join(root, 'judge'))) {
      const code = readFileSync(join(root, 'judge', file), 'utf8');
      expect(code, file).not.toMatch(/\.(genre|artist|tags)\b|analysis[!?]*\.key|track[!?]*\.energy/);
    }
  });
  test('no rule, drill or remark talks about which songs go together', () => {
    const forbidden = /(wrong|bad|better|right|good) (song|choice)|songs? (that )?(do not |don't )?(fit|match|go) together|(does|do) not fit|taste|clash|same genre|in key|harmonic/i;
    const texts = [
      ...DRILLS.flatMap((d) => [d.title, d.why, ...d.steps.map((s) => s.text), ...([1, 2, 3] as const).map((n) => d.aim(n))]),
      ...GIGS.flatMap((g) => [g.title, g.brief, ...g.rules.map((r) => r.text)]), ...Object.keys(gigRules),
      ...[...Object.values(PROBLEMS), ...Object.values(PRAISE)].flat().map((say) => say({ n: 'N', m: 'M', name: 'Cut' })),
    ];
    expect(texts.filter((t) => forbidden.test(t))).toEqual([]);
  });
});
