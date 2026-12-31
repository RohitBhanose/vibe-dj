import { describe, expect, test } from 'vitest';
import { beatAt, bpmAt, countFrom, matchRate, mod, partAt, timeAt, wrap } from '@/shared/music';
import type { Grid } from '@/shared/types';
import { makeDesk, makeTrack } from './sim';

const beat = 0.5; // 120 BPM

describe('A4 Cue', () => {
  test('while playing it jumps to the cue point and stops', () => {
    const { engine, run } = makeDesk();
    engine.play(0); run(3);
    engine.cueDown(0); engine.cueUp(0); run(0.1);
    expect(engine.decks[0].playing).toBe(false);
    expect(engine.position(0)).toBeCloseTo(0.2, 4);
  });
  test('stopped somewhere else it sets the cue, on the beat when Quantize is on', () => {
    const { engine, run } = makeDesk();
    engine.play(0); run(3.1); engine.pause(0); run(0.1);
    engine.cueDown(0); engine.cueUp(0);
    const cue = engine.decks[0].cue;
    expect((cue - 0.2) / beat).toBeCloseTo(Math.round((cue - 0.2) / beat), 6);
    expect(cue).toBeGreaterThan(2.5);
    expect(engine.position(0)).toBeCloseTo(cue, 5);
    engine.setQuantize(false);
    engine.seek(0, 7.777); engine.cueDown(0); engine.cueUp(0);
    expect(engine.decks[0].cue).toBeCloseTo(7.777, 5);
  });
  test('stopped on the cue it plays while held and returns when released', () => {
    const { engine, run } = makeDesk();
    engine.cueDown(0); run(1.2);
    expect(engine.decks[0].playing).toBe(true);
    expect(engine.position(0)).toBeCloseTo(1.4, 2);
    engine.cueUp(0); run(0.05);
    expect(engine.decks[0].playing).toBe(false);
    expect(engine.position(0)).toBeCloseTo(0.2, 4);
  });
  test('pressing Play while Cue is held keeps the deck playing', () => {
    const { engine, run } = makeDesk();
    engine.cueDown(0); run(0.4); engine.playPause(0); engine.cueUp(0); run(0.4);
    expect(engine.decks[0].playing).toBe(true);
    expect(engine.position(0)).toBeCloseTo(1.0, 2);
  });
  test('Stop returns to the cue point', () => {
    const { engine, run } = makeDesk();
    engine.play(0); run(2); engine.stop(0); run(0.1);
    expect(engine.position(0)).toBeCloseTo(0.2, 4);
  });
});

test('a command right after Play does not stop the deck, although it has not sounded yet', () => {
  const { engine, run } = makeDesk();
  engine.play(0); engine.loop(0, 8); engine.setKeyLock(0, false);
  expect(engine.decks[0]).toMatchObject({ playing: true, loop: { beats: 8 } });
  run(1); expect(engine.decks[0].playing).toBe(true); expect(engine.position(0)).toBeCloseTo(1.188, 2);
  engine.playPause(0); engine.playPause(0); engine.pause(0); run(0.1);
  expect(engine.decks[0].playing).toBe(false);
});

test('stopping is announced once, however it happens', () => {
  const { engine, run } = makeDesk();
  const stops: string[] = [];
  engine.on('act', ({ name }) => { if (name === 'stop') stops.push(name); });
  engine.play(0); run(1); engine.pause(0); run(0.2); expect(stops).toHaveLength(1);
  engine.play(0); run(1); engine.cueDown(0); engine.cueUp(0); run(0.2); expect(stops).toHaveLength(2);
  engine.play(0); run(1); engine.stop(0); run(0.2); expect(stops).toHaveLength(3);
});

describe('A4 Sync', () => {
  test('starts in phase and matches the tempo, without touching the phrase', () => {
    const { engine, run } = makeDesk(120, 126);
    engine.play(0); run(3.21);
    engine.setSync(1, true); engine.play(1); run(1);
    expect(engine.bpm(1)).toBeCloseTo(120, 8);
    expect(Math.abs(engine.beatOffsetMs(1)!)).toBeLessThan(0.01);
    const bars = beatAt(engine.grid(0)!, engine.position(0)) - beatAt(engine.grid(1)!, engine.position(1));
    expect(Math.abs(bars / 32 - Math.round(bars / 32))).toBeGreaterThan(0.01);
  });
  test('slides a playing deck into phase and follows tempo changes', () => {
    const { engine, run } = makeDesk(120, 126);
    engine.play(0); run(1.13); engine.play(1); run(1);
    expect(Math.abs(engine.beatOffsetMs(1)!)).toBeGreaterThan(5);
    engine.setSync(1, true); run(0.5);
    expect(Math.abs(engine.beatOffsetMs(1)!)).toBeLessThan(0.05);
    engine.setPitch(0, 4); run(1);
    expect(engine.bpm(1)).toBeCloseTo(124.8, 6);
  });
  test('allows half and double time', () => {
    expect(matchRate(88, 174)).toBeCloseTo(174 / 176, 9);
    const { engine, run } = makeDesk(88, 174);
    engine.play(0); run(2.3); engine.setSync(1, true); engine.play(1); run(1);
    expect(engine.bpm(1)).toBeCloseTo(176, 6);
    expect(Math.abs(engine.beatOffsetMs(1)!)).toBeLessThan(0.01);
  });
  test('moving the tempo slider turns Sync off', () => {
    const { engine } = makeDesk();
    engine.setSync(1, true); engine.setPitch(1, 2);
    expect(engine.decks[1].sync).toBe(false);
  });
  test('holds the beat on a track whose tempo moves, once anchors are placed', () => {
    const { engine, run } = makeDesk(120, 120);
    const grid = engine.grid(1)!;
    engine.setGrid(1, { ...grid, anchors: [{ beat: 0, time: 0.33 }, { beat: 32, time: 16.63 }, { beat: 64, time: 32.4 }, { beat: 96, time: 48.5 }] });
    engine.play(0); run(0.4); engine.setSync(1, true); engine.play(1);
    for (let i = 0; i < 40; i++) { run(1); expect(Math.abs(engine.beatOffsetMs(1)!)).toBeLessThan(12); }
  });
});

/** A song of 100 BPM that somebody cut at 60 s: the beat goes on, but 0.27 s late. */
const CUT: Grid = { bpm: 100, beatsPerBar: 4, anchors: [{ beat: 0, time: 0.2 }, { beat: 99, time: 59.6 }, { beat: 100, time: 60.47, cut: true }, { beat: 200, time: 120.47 }] };
/** One that goes from 103 to 160 BPM. */
const SWITCH: Grid = { bpm: 103, beatsPerBar: 4, anchors: [{ beat: 0, time: 0 }, { beat: 103, time: 60 }, { beat: 104, time: 60.5, cut: true }, { beat: 264, time: 120.5 }] };

describe('Sync with real songs', () => {
  const barsApart = (engine: ReturnType<typeof makeDesk>['engine']): number => Math.abs(wrap(engine.beat(0)! - engine.beat(1)!, 4));

  test.each([0, 1] as const)('a cut in the song on deck %i is caught within a beat', (cut) => {
    const { engine, run } = makeDesk(100, 100);
    engine.setGrid(cut, CUT);
    engine.seek(cut, 50); engine.play(0); run(0.8); engine.setSync(1, true); engine.play(1); run(5);
    expect(Math.abs(engine.beatOffsetMs(1)!)).toBeLessThan(1);
    let off = 0;
    for (let i = 0; i < 100; i++) {
      run(0.1);
      const part = engine.position(cut);
      if (part > 59.6 && part < 61) continue;
      off = Math.max(off, Math.abs(engine.beatOffsetMs(1)!));
      expect(engine.bpm(1)).toBeCloseTo(engine.bpm(0)!, 0);
    }
    expect(engine.position(cut)).toBeGreaterThan(62);
    expect(off).toBeLessThan(1);
    expect(engine.decks[1].sync).toBe(true);
  });
  test('at a cut the tempo stays what it was', () => {
    for (let t = 1; t < 119; t += 0.13) expect(bpmAt(CUT, t)).toBeCloseTo(100, 6);
    expect(bpmAt(SWITCH, 60.2)).toBeCloseTo(103, 6);
    expect(bpmAt(SWITCH, 61)).toBeCloseTo(160, 6);
    expect([partAt(CUT, 60.4), partAt(CUT, 60.5)]).toEqual([0, 1]);
  });
  test('a song that turns into another tempo does not drag the other one along', () => {
    const { engine, run } = makeDesk(103, 100);
    engine.setGrid(0, SWITCH);
    const lost: number[] = [];
    engine.on('letgo', ({ deck }) => lost.push(deck));
    engine.seek(0, 55); engine.play(0); engine.setSync(1, true); engine.play(1); run(4);
    const before = engine.decks[1].pitch;
    run(6);
    expect(lost).toEqual([1]);
    expect(engine.decks[1]).toMatchObject({ sync: false, playing: true });
    expect(engine.decks[1].pitch).toBeCloseTo(before, 3);
  });
  test('loading the next song never changes the speed of the one the room hears', () => {
    const { engine, run } = makeDesk(120, 126);
    engine.play(0); run(1); engine.setSync(1, true); engine.play(1); run(1); engine.pause(0);
    expect(engine.bpm(1)).toBeCloseTo(120, 6);
    const next = makeTrack('next', 93);
    engine.load(0, next.track, next.audio); run(2);
    expect(engine.bpm(1)).toBeCloseTo(120, 6);
    engine.setSync(0, true); engine.play(0); run(1);
    expect(engine.bpm(1)).toBeCloseTo(120, 6);
    expect(engine.bpm(0)).toBeCloseTo(120, 6);
  });
  test('pressed while both play, Sync brings the bars together, not only the beats', () => {
    for (const wait of [0.6, 1.13, 1.7, 2.24]) {
      const { engine, run } = makeDesk(120, 126);
      engine.play(0); run(wait); engine.play(1); run(3); engine.setSync(1, true); run(0.5);
      expect(barsApart(engine), `started after ${wait}`).toBeLessThan(0.001);
    }
  });
});

describe('playing by ear when the sound arrives late', () => {
  const LAG = 0.173;
  test.each([true, false])('a press on the one that is heard starts on the one, Sync %s', (sync) => {
    const { engine, run } = makeDesk(140, 140);
    engine.lag = () => LAG;
    engine.setSync(1, sync);
    engine.play(0);
    // The start of bar 3 leaves the desk now, and is heard and answered a moment later.
    run(timeAt(engine.grid(0)!, 8) - 0.2 + LAG);
    engine.playPause(1); run(1);
    expect(Math.abs(wrap(engine.beat(0)! - engine.beat(1)!, 4))).toBeLessThan(0.06);
  });
  test('the first song simply starts', () => {
    const { engine, run } = makeDesk();
    engine.lag = () => LAG;
    engine.playPause(0); run(1);
    expect(engine.position(0)).toBeCloseTo(1.188, 2);
  });
  test('the screen shows what is heard: never before the start, never after a jump goes back', () => {
    const { engine, run } = makeDesk();
    engine.lag = () => LAG;
    engine.play(0); run(0.05);
    expect(engine.heard(0)).toBeCloseTo(0.2, 3);
    run(2);
    expect(engine.position(0) - engine.heard(0)).toBeCloseTo(LAG, 3);
    engine.setQuantize(false); engine.seek(0, 40); run(0.03);
    expect(engine.heard(0)).toBeCloseTo(40, 2);
    engine.loop(0, 1); run(3);
    const { start, end } = engine.decks[0].loop!;
    for (let i = 0; i < 50; i++) { run(0.03); expect(engine.heard(0)).toBeGreaterThanOrEqual(start - 1e-6); expect(engine.heard(0)).toBeLessThan(end); }
    engine.loopOff(0); engine.pause(0); run(0.02);
    expect(engine.heard(0)).toBe(engine.position(0));
  });
});

test('counting anew moves only the numbers, and only in the part that is wrong', () => {
  for (const time of [30.05, 90.05]) {
    const grid = countFrom(CUT, time);
    expect(grid.anchors.map((a) => a.time)).toEqual(CUT.anchors.map((a) => a.time));
    expect(mod(Math.round(beatAt(grid, time)), 4)).toBe(0);
    const far = time < 60 ? 90 : 30;
    expect(mod(Math.round(beatAt(grid, far)) - Math.round(beatAt(CUT, far)), 4)).toBe(0);
    expect(grid.anchors.every((a, i) => i === 0 || a.beat > grid.anchors[i - 1]!.beat)).toBe(true);
  }
});

describe('A4 hot cues, loops, slip and preview', () => {
  test('an empty pad sets, a filled pad jumps and keeps the beat, delete clears', () => {
    const { engine, run } = makeDesk();
    engine.play(0); run(2.12); engine.hotCueDown(0, 0); engine.hotCueUp(0, 0);
    const cue = engine.decks[0].hotCues[0]!.time;
    run(4.05);
    const before = beatAt(engine.grid(0)!, engine.position(0)) % 1;
    engine.hotCueDown(0, 0); run(0.02);
    const after = beatAt(engine.grid(0)!, engine.position(0)) % 1;
    expect(Math.abs(engine.position(0) - cue)).toBeLessThan(0.6);
    expect(Math.abs(((after - before - 0.04 + 1.5) % 1) - 0.5)).toBeLessThan(0.001);
    engine.deleteHotCue(0, 0);
    expect(engine.decks[0].hotCues[0]).toBeNull();
  });
  test('a jump while it plays keeps the beat and lands at most half a beat from the place asked for', () => {
    const { engine, run } = makeDesk();
    engine.play(0); run(3.13);
    const of = (at: number): number => beatAt(engine.grid(0)!, at);
    const phase = (x: number): number => x - Math.floor(x);
    for (let goal = 20; goal < 23; goal += 0.07) {
      const before = phase(of(engine.position(0)));
      engine.seek(0, goal); run(0.02);
      const now = of(engine.position(0)) - 0.02 / beat;
      const off = Math.abs(phase(now) - before);
      expect(Math.min(off, 1 - off), `beat kept at ${goal}`).toBeLessThan(0.001);
      expect(Math.abs(now - of(goal)), `place at ${goal}`).toBeLessThan(0.5 + 0.03);
    }
  });
  test('a hot cue on a stopped deck plays while held', () => {
    const { engine, run } = makeDesk();
    engine.seek(0, 10.2); engine.setHotCue(0, 2); engine.seek(0, 0);
    engine.hotCueDown(0, 2); run(0.5);
    expect(engine.position(0)).toBeCloseTo(10.7, 2);
    engine.hotCueUp(0, 2); run(0.1);
    expect(engine.decks[0].playing).toBe(false);
    expect(engine.position(0)).toBeCloseTo(10.2, 3);
  });
  test('loop starts on the beat, halves while running and leaves in time', () => {
    const { engine, run } = makeDesk();
    engine.play(0); run(2.03); engine.loop(0, 4); run(5);
    const loop = engine.decks[0].loop!;
    expect(loop.end - loop.start).toBeCloseTo(2, 6);
    expect(engine.position(0)).toBeLessThan(loop.end);
    engine.resizeLoop(0, 0.5); run(3);
    expect(engine.decks[0].loop!.end - loop.start).toBeCloseTo(1, 6);
    expect(engine.position(0)).toBeLessThan(loop.start + 1);
    engine.loop(0, 2); run(2);
    expect(engine.decks[0].loop).toBeNull();
    expect(engine.position(0)).toBeGreaterThan(loop.end - 1);
  });
  test('loops go from 1/32 beat to 64 beats', () => {
    const { engine, run } = makeDesk();
    engine.play(0); run(1); engine.loop(0, 1 / 16);
    engine.resizeLoop(0, 0.5); engine.resizeLoop(0, 0.5);
    expect(engine.decks[0].loop!.beats).toBe(1 / 32);
    for (let i = 0; i < 14; i++) engine.resizeLoop(0, 2);
    expect(engine.decks[0].loop!.beats).toBe(64);
  });
  test('a loop roll returns to where the track would have been', () => {
    const { engine, run } = makeDesk();
    engine.play(0); run(2); const start = engine.position(0);
    engine.rollDown(0, 0.25); run(1.3);
    expect(engine.position(0)).toBeLessThan(start + 0.3);
    engine.rollUp(0); run(0.2);
    expect(engine.position(0)).toBeCloseTo(start + 1.5, 3);
  });
  test('scratching with slip returns, without slip it stays', () => {
    for (const slip of [true, false]) {
      const { engine, run } = makeDesk();
      engine.setSlip(0, slip); engine.play(0); run(2); const start = engine.position(0);
      engine.scratch(0, -1); run(1); engine.scratchEnd(0); run(0.01);
      expect(engine.position(0)).toBeCloseTo(slip ? start + 1.01 : start - 1 + 0.02, 1);
    }
  });
  test('the preview ear hears the deck whatever its fader does', () => {
    const { engine, sim } = makeDesk();
    let preview = 0; let volume = 1;
    sim.strip = (player, s) => { if (player === 1) { preview = s.preview; volume = s.volume; } };
    engine.setPfl(1, true); engine.setVolume(1, 0);
    expect(preview).toBe(1);
    expect(volume).toBe(0);
  });
  test('beatjump moves by whole beats and takes a loop along', () => {
    const { engine, run } = makeDesk();
    engine.play(0); run(4); engine.loop(0, 4); run(0.5);
    const before = engine.decks[0].loop!.start;
    engine.beatjump(0, 8); run(0.1);
    expect(engine.decks[0].loop!.start - before).toBeCloseTo(4, 6);
    expect(engine.position(0)).toBeGreaterThan(before + 4 - 0.6);
  });
  test('the end of the track stops the deck and says so', () => {
    const { engine, run } = makeDesk();
    let ended = -1;
    engine.on('ended', (e) => { ended = e.deck; });
    engine.seek(0, 179); engine.play(0); run(1.5);
    expect(ended).toBe(0);
    expect(engine.decks[0].playing).toBe(false);
  });
});

test('a six-beat track counts six beats to the bar', () => {
  const { engine } = makeDesk();
  const { track, audio } = makeTrack('dadra', 100, { beatsPerBar: 6 });
  engine.load(0, track, audio);
  expect(timeAt(engine.grid(0)!, 6) - timeAt(engine.grid(0)!, 0)).toBeCloseTo(3.6, 6);
});

test('an ejected deck keeps no cues, loops or start point of the song that was on it', () => {
  const { engine, run } = makeDesk();
  engine.play(0); run(3); engine.setHotCue(0, 1); engine.setCue(0, 2); engine.savedLoop(0, 0); engine.loopIn(0);
  engine.eject(0);
  const { hotCues, savedLoops, cue, loopIn, track, playing } = engine.decks[0];
  expect({ hotCues, savedLoops, cue, loopIn, track, playing }).toEqual({ hotCues: Array(8).fill(null), savedLoops: Array(8).fill(null), cue: 0, loopIn: null, track: null, playing: false });
});
