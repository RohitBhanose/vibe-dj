import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { Library } from '@/desk/library';
import { unfit } from '@/desk/library';
import { emptyTrack, findMoved } from '@/main/importer';
import { beatAt, simpleGrid, timeAt } from '@/shared/music';
import { BEAT, FIX } from '@/shared/tuning';
import type { Analysis, Track } from '@/shared/types';
import { makeBench } from './bench';

const analysis = (bpm: number, change: Partial<Analysis> = {}): Analysis => ({ grid: simpleGrid(bpm, 0.4), drifts: false, sure: true, version: BEAT.version, key: '8A', loudness: -12, lufs: -12, peak: 0.6, ...change });
const song = (id: string, change: Partial<Track> = {}): Track => ({ ...emptyTrack(id, `C:/songs/${id}.mp3`, `Song ${id}`, 'Somebody', '', 200), analysis: analysis(108), ...change });
type Listen = (track: Track, beats: number, near?: { bpm: number; time: number }) => Promise<{ analysis: Analysis; waveform: null; duration: number }>;
const teach = (library: Library, analyse: Listen): void => { (library as unknown as { loader: { analyse: Listen } }).loader.analyse = analyse; };
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

describe('"Beat off?"', () => {
  /** The song really runs at 94.1, and the app thought 123. */
  const TRUTH = simpleGrid(94.1, 1.13);
  const open = async (options: { fresh?: boolean; answer?: Listen } = {}) => {
    const bench = makeBench([song('own', { analysis: analysis(123.5, { sure: false }) })]);
    const asked: { bpm: number; time: number }[] = [];
    teach(bench.library, options.answer ?? ((_t, _b, near) => { asked.push(near!); return Promise.resolve({ analysis: analysis(94.1, { grid: TRUTH }), waveform: null, duration: 200 }); }));
    await bench.desk.load(0, 'own', { force: true, ...(options.fresh ? { fresh: true } : {}) });
    const tap = (times: number, late = 0): void => {
      const { engine } = bench;
      for (let i = 0; i < times; i++) { const next = timeAt(TRUTH, Math.floor(beatAt(TRUTH, engine.position(0) - late)) + 1) + late; while (engine.position(0) < next) bench.run(0.002); bench.controls.get('beat-tap').down(); }
    };
    return { ...bench, asked, tap };
  };

  test('the song plays alone and in the middle, and the desk is put back afterwards', async () => {
    const { desk, engine, controls, load, run } = await open();
    await load(1, 'practice-glass-garden');
    engine.play(1); engine.setCrossfader(1); engine.setVolume(0, 0.3); run(1);
    controls.get('1.beat').down(); run(1);
    expect(desk.fix?.deck).toBe(0);
    expect([engine.decks[0].playing, engine.decks[1].playing, engine.crossfader, engine.decks[0].volume]).toEqual([true, false, 0, 1]);
    controls.get('1.beat').down();
    expect(desk.fix).toBeNull();
    expect([engine.decks[0].playing, engine.crossfader, engine.decks[0].volume]).toEqual([false, 1, 0.3]);
    expect(engine.position(0)).toBeCloseTo(0.4, 2);
  });
  test.each([0, 0.17])('eight taps find the exact beat, with sound that arrives %f s late', async (late) => {
    const { desk, engine, library, controls, asked, tap } = await open();
    desk.host = { ...desk.host, lag: () => late };
    controls.get('1.beat').down();
    tap(FIX.taps, late); await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]!.bpm).toBeCloseTo(94, 0);
    const beat = beatAt(TRUTH, asked[0]!.time);
    expect(Math.abs(beat - Math.round(beat))).toBeLessThan(0.03);
    expect(desk.fix).toMatchObject({ state: 'found', metronome: true });
    expect(engine.grid(0)).toEqual(TRUTH);
    controls.get('beat-done').down();
    expect(library.get('own')).toMatchObject({ gridChecked: true, analysis: { grid: TRUTH } });
    expect(unfit(library.get('own')!)).toBeNull();
    // Nobody had set a cue, so it now waits on the first bar of the real beat.
    expect(engine.decks[0].cue).toBeCloseTo(1.13, 5);
  });
  test('in a drill the deck holds a copy, and the repair is kept all the same', async () => {
    const { library, controls, tap } = await open({ fresh: true });
    controls.get('1.beat').down(); tap(FIX.taps); await settle(); controls.get('beat-done').down();
    expect(library.get('own')).toMatchObject({ gridChecked: true, analysis: { grid: TRUTH } });
  });
  test('when the song tells nothing, the taps themselves are the beat', async () => {
    const { desk, engine, controls, tap } = await open({ answer: () => Promise.reject(new Error('unreadable')) });
    controls.get('1.beat').down(); tap(FIX.taps); await settle();
    expect(desk.fix?.state).toBe('by taps');
    expect(engine.grid(0)!.bpm).toBeCloseTo(94, 0);
    const beat = beatAt(engine.grid(0)!, timeAt(TRUTH, 12));
    expect(Math.abs(beat - Math.round(beat))).toBeLessThan(0.05);
  });
  test('beat 1, half a beat, half and twice as many, and the way back', async () => {
    const { desk, engine, controls, run } = await open();
    const before = engine.grid(0)!;
    controls.get('1.beat').down();
    while (beatAt(engine.grid(0)!, engine.position(0)) < 5.1) run(0.01);
    controls.get('beat-one').down();
    expect(timeAt(engine.grid(0)!, 4)).toBeCloseTo(timeAt(before, 5), 6);
    controls.get('beat-half').down();
    expect(timeAt(engine.grid(0)!, 4)).toBeCloseTo(timeAt(before, 5.5), 6);
    controls.get('beat-slower').down(); expect(engine.grid(0)!.bpm).toBeCloseTo(61.75, 6);
    controls.get('beat-faster').down(); controls.get('beat-faster').down(); expect(engine.grid(0)!.bpm).toBeCloseTo(247, 6);
    controls.get('beat-undo').down();
    expect(engine.grid(0)).toEqual(before);
    expect(desk.fix?.changed).toBe(false);
  });
  test('a song with an unclear beat says so when it is loaded, and stays out of the drills', async () => {
    const { desk, library } = await open();
    expect(desk.notice?.text).toMatch(/hard to hear.*Beat off\?/);
    expect(unfit(library.get('own')!)).toMatch(/hard to hear/);
  });
});

test('songs from an older version are listened to again, and what the player set stays', async () => {
  const old = analysis(80, { sure: undefined, version: undefined } as never);
  const cues = song('cues', { analysis: old, cue: 12.5 });
  const { library, desk } = makeBench([cues, song('checked', { analysis: old, gridChecked: true }), song('new'), song('gone', { analysis: old, missing: true }), song('locked', { analysis: old })]);
  const heard: string[] = [];
  teach(library, (t) => { heard.push(t.id); return t.id === 'locked' ? Promise.reject(new Error('in use')) : Promise.resolve({ analysis: analysis(94.1), waveform: null, duration: 200 }); });
  const work = library.renew();
  // A song that is asked for meanwhile comes with its new beat.
  await desk.load(0, 'cues', { force: true });
  expect(desk.engine.grid(0)!.bpm).toBe(94.1);
  await work;
  expect(heard.sort()).toEqual(['cues', 'locked']);
  expect(library.get('cues')).toMatchObject({ cue: 12.5, analysis: { version: BEAT.version } });
  expect(library.get('checked')!.analysis!.grid.bpm).toBe(80);
  expect(library.get('locked')!.analysis!.grid.bpm).toBe(80);
  expect(library.busy).toBeNull();
});

test('files that were tidied away are found by name, and a different song of the same name is not taken', async () => {
  const root = mkdtempSync(join(resolve('.tmp'), 'moved-'));
  const deep = join(root, 'Music', 'Album');
  mkdirSync(deep, { recursive: true }); mkdirSync(join(root, 'Music', 'node_modules'));
  const wav = resolve('tests/fixtures/tagged.wav');
  copyFileSync(wav, join(deep, 'One.WAV')); copyFileSync(wav, join(root, 'Music', 'Two.wav')); copyFileSync(wav, join(root, 'Music', 'node_modules', 'Three.wav'));
  writeFileSync(join(root, 'Music', 'notes.txt'), 'x');
  const { parseFile } = await import('music-metadata');
  const { duration } = (await parseFile(wav, { duration: true })).format;
  const lost = (id: string, name: string, seconds: number): Track => emptyTrack(id, join(root, 'Downloads', name), id, '', '', seconds);
  const found = await findMoved([lost('a', 'one.wav', duration!), lost('b', 'Two.wav', duration! + 60), lost('c', 'Three.wav', duration!), lost('d', 'Four.wav', 10)], [join(root, 'Music'), join(root, 'nowhere')]);
  expect(found).toEqual([{ id: 'a', source: join(deep, 'One.WAV') }]);
});
