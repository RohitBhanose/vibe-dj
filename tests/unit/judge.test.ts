import { describe, expect, test } from 'vitest';
import { Engine } from '@/audio/engine';
import { SimBackend } from '@/audio/sim';
import { GEAR } from '@/desk/gear';
import { Coach, PRAISE, PROBLEMS } from '@/judge/coach';
import { blendSkill, Judge, phraseScore, scoresOf, scoresToLearn, updateSkills, type JudgeEvents, type Measures, type Transition } from '@/judge/judge';
import { SKILLS, type DeckId } from '@/shared/types';
import { makeTrack } from './sim';

type Song = Parameters<typeof makeTrack>[2] & { bpm?: number };

/** Two songs, a judge, and hands that act at an exact beat of the playing song. */
function booth(a: Song = {}, b: Song = {}) {
  const sim = new SimBackend();
  const engine = new Engine(sim);
  engine.setQuantize(false);
  ([a, b] as const).forEach((song, i) => { const { track, audio } = makeTrack(`song-${i}`, song.bpm ?? 120, { first: 0, duration: 600, ...song }); engine.load(i as DeckId, track, audio); sim.setPeak(i as DeckId, 0.5); });
  const judge = new Judge(engine);
  const transitions: Transition[] = [], gaps: JudgeEvents['gap'][] = [], clips: JudgeEvents['clip'][] = [];
  judge.on('transition', (t) => transitions.push(t));
  judge.on('gap', (g) => gaps.push(g));
  judge.on('clip', (c) => clips.push(c));
  let sinceLook = 0;
  const run = (seconds: number): void => {
    for (let left = seconds; left > 1e-9; left -= 0.005) {
      sim.advance(Math.min(0.005, left)); engine.tick();
      if ((sinceLook += 0.005) >= 0.0249) { sinceLook = 0; judge.tick(); }
    }
  };
  const until = (beat: number, deck: DeckId = 0): void => run(Math.max(0, ((beat - engine.beat(deck)!) * 60) / engine.bpm(deck)!));
  const over = (beats: number, move: (part: number) => void, deck: DeckId = 0): void => {
    const start = engine.beat(deck)!;
    for (let i = 1; i <= 40; i++) { until(start + (beats * i) / 40, deck); move(i / 40); }
  };
  /** Starts the second song so that its beat `at` sounds together with beat `on` of the first, then shifts it by some ms. */
  const start = (on: number, at = 0, earlyMs = 0): void => {
    until(on - 0.5);
    run(((on - engine.beat(0)!) * 60) / engine.bpm(0)! - 0.012 - earlyMs / 1000);
    engine.seek(1, (at * 60) / (b.bpm ?? 120)); engine.play(1);
  };
  engine.setCrossfader(0);
  engine.play(0);
  return { sim, engine, judge, transitions, gaps, clips, run, until, over, start, last: () => transitions[transitions.length - 1]! };
}
type Booth = ReturnType<typeof booth>;

/** Low knob of the new song down, both faders open for some beats, bass traded on the bar line, old fader shut. */
function bassSwap(b: Booth, options: { on?: number; earlyMs?: number; lateBeats?: number; tradeAt?: number } = {}): Transition {
  const { on = 32, earlyMs = 0, lateBeats = 0, tradeAt = 16 } = options;
  b.engine.setKnob(1, 'low', 0);
  b.start(on + lateBeats, 0, earlyMs);
  b.engine.setCrossfader(0.5);
  b.until(on + tradeAt); b.engine.setKnob(0, 'low', 0); b.run(0.1); b.engine.setKnob(1, 'low', 0.5);
  b.until(on + tradeAt + 8); b.engine.setCrossfader(1); b.run(0.5);
  return b.last();
}

describe('a transition', () => {
  test('a clean mix scores 100 for every skill', () => {
    const t = bassSwap(booth());
    expect(t.measures.offsetMs).toBeLessThan(6);
    expect(t.scores).toEqual({ beatmatch: 100, tempo: 100, phrasing: 100, bass: 100, loudness: 100, flow: 100 });
    expect(t).toMatchObject({ from: 0, to: 1, fromTrack: 'song-0', toTrack: 'song-1', sync: false });
    expect(t.measures.overlapBeats).toBeCloseTo(24, 0);
  });
  test('it ends 0.3 s after the old song is gone, not before', () => {
    const b = booth(); b.start(8); b.engine.setCrossfader(0.5); b.run(2); b.engine.setCrossfader(1); b.run(0.25);
    expect(b.transitions).toHaveLength(0);
    b.run(0.1); expect(b.transitions).toHaveLength(1);
  });
  test('nothing happened when the new song goes silent again first', () => {
    const b = booth(); b.start(8); b.engine.setCrossfader(0.5); b.run(1.5); b.engine.setCrossfader(0); b.run(2);
    expect(b.transitions).toHaveLength(0); expect(b.judge.current).toBe(0);
    b.engine.setCrossfader(0.5); b.run(3); b.engine.setCrossfader(1); b.run(1);
    expect(b.transitions).toHaveLength(1); expect(b.last().measures.abandoned).toBe(0);
  });
  test('a long mix that is taken back costs flow in the next one', () => {
    const b = booth(); b.start(8); b.engine.setCrossfader(0.5); b.run(6); b.engine.setCrossfader(0); b.run(2);
    b.engine.setCrossfader(0.5); b.run(3); b.engine.setCrossfader(1); b.run(1);
    expect(b.last().scores.flow).toBe(50);
  });
  test('a deck with every stem muted is not audible', () => {
    const b = booth(); b.start(8);
    for (const s of ['vocal', 'drums', 'bass', 'melody'] as const) b.engine.setStem(1, s, false);
    b.engine.setCrossfader(0.5); b.run(2); expect(b.judge.running).toBeNull();
    b.engine.setStem(1, 'drums', true); b.run(0.1); expect(b.judge.running).not.toBeNull();
  });
  test('nothing counts in the sandbox', () => {
    const b = booth(); b.run(1); b.engine.enterSandbox(); b.start(8); b.engine.setCrossfader(1); b.run(3);
    expect(b.transitions).toHaveLength(0);
  });
  test('a second song on the same deck counts as a cut', () => {
    const b = booth(); b.run(3); b.engine.pause(0);
    const { track, audio } = makeTrack('song-9', 100); b.engine.load(0, track, audio); b.engine.play(0); b.run(1);
    expect(b.last()).toMatchObject({ technique: 'cut', fromTrack: 'song-0', toTrack: 'song-9' });
  });
});

describe('what is measured', () => {
  test('beat offset, early and late, survives into a signed number', () => {
    const early = bassSwap(booth(), { earlyMs: 30 }), late = bassSwap(booth(), { earlyMs: -30 });
    expect(early.measures.signedMs).toBeCloseTo(30, -1); expect(late.measures.signedMs).toBeCloseTo(-30, -1);
    expect(early.scores.beatmatch).toBeCloseTo(((53 - early.measures.offsetMs!) / 45) * 100, 5);
    expect(early.scores.beatmatch).toBeGreaterThan(40); expect(early.scores.beatmatch).toBeLessThan(60);
  });
  test('tempo gap at the moment the new song is heard, half and double time allowed', () => {
    const gap = bassSwap(booth({}, { bpm: 120.6 }));
    expect(gap.measures.tempoGap).toBeCloseTo(0.005, 4); expect(gap.scores.tempo).toBeCloseTo(52.6, 0);
    const double = bassSwap(booth({ bpm: 140 }, { bpm: 70 }));
    expect(double.scores.tempo).toBe(100); expect(double.scores.beatmatch).toBeGreaterThan(90);
  });
  test.each([[0, 100], [16, 80], [8, 60], [4, 40], [2, 0]])('a start %i beats after the phrase line gives %i for phrasing', (lateBeats, points) => {
    const t = bassSwap(booth(), { lateBeats });
    expect(t.scores.phrasing).toBe(points); expect(Math.abs(t.measures.phraseBeats!)).toBeCloseTo(lateBeats, 0);
    if (lateBeats === 2) expect(t.measures.phraseBeats).toBeLessThan(0);
  });
  test('both basslines open are counted in beats', () => {
    const b = booth(); b.start(32); b.engine.setCrossfader(0.5); b.until(41); b.engine.setCrossfader(1); b.run(0.5);
    expect(b.last().measures.bassBeats).toBeCloseTo(9, 0); expect(b.last().scores.bass).toBeCloseTo(50, -1);
  });
  test('loudness ignores the fader and hears the gain knob', () => {
    const quiet = booth({}, { loudness: -20 }); quiet.engine.setVolume(1, 0.6);
    expect(bassSwap(quiet).measures.loudnessDb).toBeCloseTo(-6, 1);
    const loud = booth({}, { loudness: -20 }); loud.engine.setKnob(1, 'gain', 0.75);
    expect(Math.abs(bassSwap(loud).measures.loudnessDb!)).toBeLessThan(2);
  });
  test('Sync is recorded', () => {
    const b = booth({}, { bpm: 124 }); b.engine.setSync(1, true);
    const t = bassSwap(b);
    expect(t.sync).toBe(true); expect(t.scores.beatmatch).toBe(100);
  });
  test('a deliberate jump is not a bad blend, a long blend at the wrong tempo is', () => {
    const jump = booth({ bpm: 92 }, { bpm: 124 }); jump.start(32); jump.engine.setCrossfader(0.5); jump.run(0.4); jump.engine.setCrossfader(1); jump.run(0.5);
    expect(jump.last().scores).toMatchObject({ beatmatch: null, tempo: null, flow: 100 });
    const smear = booth({ bpm: 92 }, { bpm: 124 }); smear.start(32); smear.engine.setCrossfader(0.5); smear.run(6); smear.engine.setCrossfader(1); smear.run(0.5);
    expect(smear.last().scores.beatmatch).toBeLessThan(20); expect(smear.last().scores.tempo).toBe(0);
  });
  test('songs with different bars have no common beat to judge', () => {
    const b = booth({}, { beatsPerBar: 7 }); b.start(32); b.engine.setCrossfader(0.5); b.run(4); b.engine.setCrossfader(1); b.run(0.5);
    expect(b.last().scores.beatmatch).toBeNull(); expect(b.last().scores.phrasing).toBe(100);
  });
  test('skills he has no controls for yet do not count', () => {
    const b = booth({}, { loudness: -30 }); b.judge.skills = new Set(['beatmatch', 'tempo', 'phrasing', 'flow']);
    const t = bassSwap(b); expect(t.scores.loudness).toBeNull(); expect(t.score).toBe(100);
  });
  test('the points of the table', () => {
    const m: Measures = { offsetMs: 8, signedMs: 8, tempoGap: 0.0005, phraseBeats: 0.5, phraseLength: 32, bassBeats: 2, loudnessDb: -2, silence: 0, abandoned: 0, overlapBeats: 16, bars: [4, 4], swapBeats: null };
    expect(Object.values(scoresOf(m, 4))).toEqual([100, 100, 100, 100, 100, 100]);
    expect(Object.values(scoresOf({ ...m, offsetMs: 53, tempoGap: -0.01, phraseBeats: 1, bassBeats: 16, loudnessDb: 9, silence: 2 }, 4)).map((v) => Math.round(v!))).toEqual([0, 0, 0, 0, 0, 0]);
    expect([0, 16, -16, 8, -8, 4, 12, 5].map((e) => phraseScore(e, 32, 4))).toEqual([100, 80, 80, 60, 60, 40, 40, 0]);
  });
  test('skill bars move a quarter of the way to each new score', () => {
    expect(blendSkill(null, 80)).toBe(80); expect(blendSkill(80, 40)).toBe(70);
    const none = Object.fromEntries(SKILLS.map((s) => [s, null])) as Record<(typeof SKILLS)[number], null>;
    expect(updateSkills({ ...none, bass: 40 }, { ...none, bass: 80, flow: 100 })).toEqual({ ...none, bass: 50, flow: 100 });
  });
});

test('a drill moves only the bars it trains, and Sync moves neither beatmatching nor tempo', () => {
  const t = bassSwap(booth());
  expect(SKILLS.filter((s) => scoresToLearn(t, null)[s] !== null)).toEqual(SKILLS);
  expect(SKILLS.filter((s) => scoresToLearn(t, ['bass', 'phrasing'])[s] !== null).sort()).toEqual(['bass', 'phrasing']);
  expect(SKILLS.filter((s) => scoresToLearn({ ...t, sync: true }, null)[s] === null).sort()).toEqual(['beatmatch', 'tempo']);
});

describe('silence', () => {
  test('a gap over 0.25 s is reported with its length', () => {
    const b = booth(); b.run(3); b.engine.pause(0); b.engine.setCrossfader(1); b.run(1.2); b.engine.play(1); b.run(1);
    expect(b.gaps).toHaveLength(1); expect(b.gaps[0]!.seconds).toBeCloseTo(1.2, 1); expect(b.last().scores.flow).toBeCloseTo(40, -1);
  });
  test('a break of 0.2 s is not a gap', () => {
    const b = booth(); b.run(3); b.engine.pause(0); b.engine.setCrossfader(1); b.run(0.17); b.engine.play(1); b.run(1);
    expect(b.gaps).toHaveLength(0); expect(b.last().scores.flow).toBe(100);
  });
  test('up to 3 s of echo tail is music, more is a gap', () => {
    const b = booth(); b.run(3); b.engine.echoOut(0); b.run(2.5); b.engine.setCrossfader(1); b.engine.play(1); b.run(1);
    expect(b.gaps).toHaveLength(0);
    const c = booth(); c.run(3); c.engine.echoOut(0); c.run(4.5); c.engine.setCrossfader(1); c.engine.play(1); c.run(1);
    expect(c.gaps).toHaveLength(1);
  });
  test('while it lasts, the length can be read', () => {
    const b = booth(); b.run(3); b.engine.pause(0); b.run(5); expect(b.judge.silence()).toBeCloseTo(5, 1);
  });
  test('clips are passed on once a second at most', () => {
    const b = booth(); b.sim.setPeak(0, 1.6); b.run(2.5); expect(b.clips.length).toBeGreaterThanOrEqual(2); expect(b.clips.length).toBeLessThanOrEqual(3);
  });
});

describe('D5 techniques: each with a near miss', () => {
  const both = (b: Booth, on = 32): void => { b.start(on); b.engine.setCrossfader(0.5); };
  const leave = (b: Booth): Transition => { b.engine.setCrossfader(1); b.run(0.6); return b.last(); };

  test('bass swap', () => {
    const t = bassSwap(booth()); expect(t.technique).toBe('bass swap'); expect(t.measures.swapBeats).toBeLessThan(0.5);
  });
  test('not a bass swap when it lands two beats off the bar line', () => { expect(bassSwap(booth(), { tradeAt: 18 }).technique).toBe('blend'); });
  test('not a bass swap when the basslines trade places six beats apart', () => {
    const b = booth(); b.engine.setKnob(1, 'low', 0); both(b); b.until(42); b.engine.setKnob(1, 'low', 0.5); b.until(48); b.engine.setKnob(0, 'low', 0); b.until(56);
    expect(leave(b).technique).toBe('blend');
  });

  test('cut', () => { const b = booth(); b.start(32); b.run(0.02); expect(leave(b).technique).toBe('cut'); });
  test('not a cut when both play for two beats', () => { const b = booth(); both(b); b.until(34); expect(leave(b).technique).toBe('blend'); });

  test('echo out', () => {
    const b = booth(); b.until(31.9); b.engine.echoOut(0); b.start(33); b.engine.setCrossfader(1); b.run(1);
    expect(b.last().technique).toBe('echo out'); expect(b.gaps).toHaveLength(0);
  });
  test('an echo or a spin covers a change of tempo, a cut from song to song does not', () => {
    const b = booth({ bpm: 120 }, { bpm: 124 }); b.until(31.9); b.engine.echoOut(0); b.start(33); b.engine.setCrossfader(1); b.run(1);
    expect(b.last()).toMatchObject({ technique: 'echo out', scores: { tempo: null } });
    const c = booth({ bpm: 120 }, { bpm: 124 }); c.start(32); c.run(0.02);
    expect(leave(c)).toMatchObject({ technique: 'cut', scores: { tempo: 0 } });
  });
  test('not an echo out when the new song only comes in long after the tail', () => {
    const b = booth(); b.until(31.9); b.engine.echoOut(0); b.run(6); b.engine.setCrossfader(1); b.engine.play(1); b.run(1);
    expect(b.last().technique).not.toBe('echo out');
  });

  test('filter fade', () => { const b = booth(); both(b); b.over(12, (p) => b.engine.setKnob(0, 'filter', 0.5 - p * 0.5)); expect(leave(b).technique).toBe('filter fade'); });
  test('not a filter fade when it only closes a little', () => { const b = booth(); both(b); b.over(12, (p) => b.engine.setKnob(0, 'filter', 0.5 - p * 0.12)); expect(leave(b).technique).toBe('blend'); });
  test('not a filter fade when it slams shut', () => { const b = booth(); both(b); b.until(44); b.engine.setKnob(0, 'filter', 0); b.until(45); expect(leave(b).technique).toBe('blend'); });

  test('loop out', () => { const b = booth(); b.until(32); b.engine.loop(0, 4); b.start(40); b.engine.setCrossfader(0.5); b.until(35, 0); b.run(6); expect(leave(b).technique).toBe('loop out'); });
  test('not a loop out when the loop is released before leaving', () => { const b = booth(); both(b); b.engine.loop(0, 4); b.run(5); b.engine.loopOff(0); b.run(1); expect(leave(b).technique).toBe('blend'); });

  test('backspin', () => { const b = booth(); b.until(31); b.engine.backspin(0); b.run(0.4); b.engine.setCrossfader(1); b.engine.play(1); b.run(1); expect(b.last().technique).toBe('backspin'); expect(b.gaps).toHaveLength(0); });
  test('not a backspin when the spin was an old one', () => { const b = booth(); b.until(8); b.engine.backspin(0); b.run(2); b.engine.play(0); b.run(6); b.engine.play(1); b.run(0.05); expect(leave(b).technique).toBe('cut'); });

  test('stem swap', () => { const b = booth(); b.engine.setStem(1, 'vocal', false); both(b); b.until(40); b.engine.setStem(1, 'vocal', true); b.engine.setStem(0, 'vocal', false); b.until(52); expect(leave(b).technique).toBe('stem swap'); });
  test('not a stem swap when a part is muted for a moment', () => { const b = booth(); both(b); b.until(40); b.engine.setStem(0, 'vocal', false); b.until(41); b.engine.setStem(0, 'vocal', true); b.until(52); expect(leave(b).technique).toBe('blend'); });

  test('tempo ride', () => {
    const b = booth({ bpm: 100 }, { bpm: 108 }); b.until(8); b.over(64, (p) => b.engine.setPitch(0, p * 8)); b.until(80);
    expect(b.judge.tempoRide()!.change).toBeCloseTo(0.08, 2);
    b.engine.play(1); b.engine.setCrossfader(0.5); b.run(6); expect(leave(b).technique).toBe('tempo ride');
  });
  test('not a tempo ride when it is rushed', () => {
    const b = booth({ bpm: 100 }, { bpm: 108 }); b.until(8); b.over(12, (p) => b.engine.setPitch(0, p * 8)); b.until(80);
    expect(b.judge.tempoRide()).toBeNull();
    b.engine.play(1); b.engine.setCrossfader(0.5); b.run(6); expect(leave(b).technique).toBe('blend');
  });
});

describe('D6 the coach', () => {
  const worst: [string, (b: Booth) => Transition, RegExp][] = [
    ['beatmatch early', (b) => bassSwap(b, { earlyMs: 40 }), /4\d ms|3\d ms/],
    ['beatmatch late', (b) => bassSwap(b, { earlyMs: -40 }), /4\d ms|3\d ms/],
    ['phrasing early', (b) => bassSwap(b, { on: 56 }), /8 beats/],
    ['phrasing late', (b) => bassSwap(b, { lateBeats: 2 }), /2 beats/],
  ];
  test.each(worst)('%s is named with its number and a next step', (key, play, number) => {
    const text = new Coach().sentence(play(booth()));
    expect(text).toMatch(number);
    expect(PROBLEMS[key]!.map((say) => say({ n: number.exec(text)![0], m: '', name: '' }))).toContain(text);
  });
  test('tempo, loudness, bass, silence and odd bars', () => {
    const coach = new Coach();
    const base = bassSwap(booth());
    const say = (m: Partial<Measures>): string => { const measures = { ...base.measures, ...m }; return coach.sentence({ ...base, measures, scores: scoresOf(measures, 4) }); };
    expect(say({ tempoGap: 0.012 })).toMatch(/1\.2% faster/); expect(say({ tempoGap: -0.012 })).toMatch(/1\.2% slower/);
    expect(say({ loudnessDb: 6 })).toMatch(/6\.0 dB louder/); expect(say({ loudnessDb: -6 })).toMatch(/6\.0 dB quieter/);
    expect(say({ bassBeats: 14 })).toMatch(/14 beats/); expect(say({ silence: 1.4 })).toMatch(/1\.4 seconds/);
    expect(say({ abandoned: 2 })).toMatch(/twice/); expect(say({ bars: [4, 7] })).toMatch(/7/);
  });
  test('at least four ways to say everything, and none repeats within four', () => {
    for (const list of [...Object.values(PROBLEMS), ...Object.values(PRAISE)]) expect(new Set(list).size).toBeGreaterThanOrEqual(4);
    const coach = new Coach(), late = bassSwap(booth(), { earlyMs: -40 });
    expect(new Set([1, 2, 3, 4].map(() => coach.sentence(late))).size).toBe(4);
  });
  test('it speaks only of what is on his desk, and still has four ways to say it', () => {
    const base = bassSwap(booth());
    const early = bassSwap(booth(), { earlyMs: 40 });
    const kinds: Partial<Measures>[] = [{ tempoGap: 0.012 }, { tempoGap: -0.012 }, { loudnessDb: 6 }, { loudnessDb: -6 }, { bassBeats: 14 }, { silence: 1.4 }, { abandoned: 2 }, { phraseBeats: 8 }, { phraseBeats: -2 }];
    for (const level of [3, 4, 5]) {
      const coach = new Coach((gear) => GEAR[gear] <= level);
      const scored = kinds.map((m) => { const measures = { ...base.measures, ...m }; const scores = scoresOf(measures, 4); return { ...base, measures, scores: level < 4 ? { ...scores, bass: null, loudness: null } : scores }; });
      for (const t of [early, ...scored]) {
        const said = [1, 2, 3, 4].map(() => coach.sentence(t));
        if (level < 4 && (t.measures.loudnessDb !== base.measures.loudnessDb || t.measures.bassBeats !== base.measures.bassBeats)) continue;
        expect(new Set(said).size, said[0]).toBe(4);
        if (level < 6) expect(said.join(' ')).not.toMatch(/\bloop\b/);
        if (level < 5) expect(said.join(' ')).not.toMatch(/nudge|tempo slider|preview ear|PFL/i);
        if (level < 4) expect(said.join(' ')).not.toMatch(/Gain|Low knob/);
      }
    }
  });
  test('praise names only what was measured, and never beatmatching when Sync did it', () => {
    const coach = new Coach(), good = bassSwap(booth());
    expect(coach.sentence(good)).toMatch(/beat/);
    const synced: Transition = { ...good, technique: 'blend', sync: true };
    for (let i = 0; i < 12; i++) expect(coach.sentence(synced)).not.toMatch(/\bms\b/);
  });
  test('D7 it never talks about the choice of songs', () => {
    const all = [...Object.values(PROBLEMS), ...Object.values(PRAISE)].flat().map((say) => say({ n: 'N', m: 'M', name: 'Cut' }));
    for (const text of all) expect(text).not.toMatch(/choice|choose|wrong song|better song|genre|taste|does not fit|key/i);
  });
});
