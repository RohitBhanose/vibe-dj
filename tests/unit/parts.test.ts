import { describe, expect, test } from 'vitest';
import { DeckCore, type DeckAction } from '@/audio/deck-core';
import type { StemQueue as Queue } from '@/desk/stem-queue';
import { StemQueue } from '@/desk/stem-queue';
import { Desk } from '@/desk/desk';
import { STEMS, type AudioPart, type PartName } from '@/shared/types';
import { padViews } from '@/desk/pads';
import { makeBench, silentAudio } from './bench';

const SR = 44100;
const tone = (hz: number, level: number): Float32Array => Float32Array.from({ length: SR * 4 }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / SR));
const add = (a: Float32Array, b: Float32Array): Float32Array => a.map((x, i) => x + b[i]!);
/** How much of one pitch is in a second of sound. */
const heard = (data: Float32Array, hz: number): number => {
  let re = 0, im = 0;
  data.forEach((x, i) => { const w = (2 * Math.PI * hz * i) / SR; re += x * Math.cos(w); im += x * Math.sin(w); });
  return (2 * Math.hypot(re, im)) / data.length;
};
/** The second second of what a deck plays, after these actions at the start. */
function play(parts: AudioPart[], actions: DeckAction[], later: DeckAction[] = []): { left: Float32Array; core: DeckCore } {
  const core = new DeckCore(SR);
  let seq = 0;
  core.post({ type: 'load', parts, length: SR * 4, seq: ++seq });
  core.post({ type: 'play', seq: ++seq });
  for (const a of actions) core.post({ ...a, seq: ++seq });
  for (const a of later) core.post({ ...a, at: 0.5, seq: ++seq });
  const left = new Float32Array(SR);
  for (let i = 0; i + 128 <= SR * 2; i += 128) {
    const out: [Float32Array, Float32Array] = [new Float32Array(128), new Float32Array(128)];
    core.process(out, 128, i / SR);
    if (i >= SR) left.set(out[0].subarray(0, Math.min(128, SR * 2 - i)), i - SR);
  }
  return { left, core };
}

describe('the drums come apart into the kick and the rest', () => {
  // 55 Hz is where a kick sits, 8 kHz where a hi-hat does.
  const drums: AudioPart[] = [{ stem: 'drums', channels: [add(tone(55, 0.4), tone(8000, 0.2))] }];
  const off = (drum: 'kick' | 'hihat'): DeckAction => ({ type: 'drum', drum, gain: 0 });

  test('with both on, the drums are the same to the last bit', () => {
    const { left } = play(drums, []);
    // The deck has played whole blocks of 128, so the second second begins at the first block after it.
    const from = Math.ceil(SR / 128) * 128;
    for (let i = from - SR; i < SR - 256; i += 97) expect(left[i]).toBe(drums[0]!.channels[0]![SR + i]);
  });
  test('without the kick only the hi-hat is left, and the other way round', () => {
    const hats = play(drums, [off('kick')]).left;
    expect(heard(hats, 55)).toBeLessThan(0.4 * 0.03);
    expect(heard(hats, 8000)).toBeGreaterThan(0.19);
    const kick = play(drums, [off('hihat')]).left;
    expect(heard(kick, 55)).toBeGreaterThan(0.38);
    expect(heard(kick, 8000)).toBeLessThan(0.2 * 0.01);
  });
  test('other parts are never touched', () => {
    const bass: AudioPart[] = [{ stem: 'bass', channels: [tone(55, 0.4)] }];
    expect(heard(play(bass, [off('kick'), off('hihat')]).left, 55)).toBeGreaterThan(0.39);
  });
  test('stems that arrive while a song plays join at the same place, with the same parts off', () => {
    const whole: AudioPart[] = [{ stem: 'mix', channels: [add(tone(220, 0.3), tone(1000, 0.3))] }];
    const parts: AudioPart[] = [{ stem: 'vocal', channels: [tone(220, 0.3)] }, { stem: 'melody', channels: [tone(1000, 0.3)] }];
    const plain = play(whole, []);
    const swapped = play(whole, [], [{ type: 'swap', parts, length: SR * 4 }]);
    expect(swapped.core.playing).toBe(true);
    expect(swapped.core.position).toBe(plain.core.position);
    for (let i = 200; i < SR - 256; i += 997) expect(swapped.left[i]).toBeCloseTo(plain.left[i]!, 4);
    const muted = play(whole, [], [{ type: 'swap', parts, length: SR * 4 }, { type: 'stem', stem: 'vocal', gain: 0 }]).left;
    expect(heard(muted, 220)).toBeLessThan(0.001);
    expect(heard(muted, 1000)).toBeGreaterThan(0.29);
  });
});

describe('Acapella, Instrumental, Kick and Hi-hat on the desk', () => {
  const on = (engine: ReturnType<typeof makeBench>['engine']): PartName[] => (['vocal', 'kick', 'hihat', 'bass', 'melody'] as const).filter((p) => engine.partOn(0, p));

  test('each button leaves the right parts, is lit, and brings everything back when pressed again', async () => {
    const { engine, controls, load } = makeBench();
    await load(0, 'practice-lift-the-lights');
    for (const [name, left] of [['acapella', ['vocal']], ['instrumental', ['kick', 'hihat', 'bass', 'melody']]] as const) {
      const button = controls.get(`1.${name}`);
      expect(button.lit(), name).toBe(false);
      button.down();
      expect(on(engine), name).toEqual(left);
      expect(button.lit(), name).toBe(true);
      button.down();
      expect(on(engine), name).toHaveLength(5);
    }
    // From one straight to the other.
    controls.get('1.acapella').down(); controls.get('1.instrumental').down();
    expect(on(engine)).toEqual(['kick', 'hihat', 'bass', 'melody']);
    expect([controls.get('1.acapella').lit(), controls.get('1.instrumental').lit()]).toEqual([false, true]);
  });
  test('the drums are on while one half of them is', async () => {
    const { engine, load } = makeBench();
    await load(0, 'practice-lift-the-lights');
    engine.setPart(0, 'kick', false);
    expect(engine.decks[0]).toMatchObject({ stems: { drums: true }, drums: { kick: false, hihat: true } });
    engine.setPart(0, 'hihat', false);
    expect(engine.decks[0].stems.drums).toBe(false);
    engine.setPart(0, 'drums', true);
    expect(engine.decks[0].drums).toEqual({ kick: true, hihat: true });
    engine.onlyStem(0, 'kick');
    expect(on(engine)).toEqual(['kick']);
    expect(engine.bassOpen(0)).toBeGreaterThan(0.9);
    engine.onlyStem(0, 'hihat');
    expect(engine.bassOpen(0)).toBe(0);
    engine.onlyStem(0, 'hihat');
    expect(on(engine)).toHaveLength(5);
  });
  test('the pads show which parts are out, and light no lamp for them', async () => {
    const { desk, controls, load } = makeBench();
    await load(0, 'practice-lift-the-lights');
    desk.setPadPage(0, 'stems');
    const seen = (what: 'out' | 'lit'): string[] => padViews(desk, 0).filter((v) => v[what]).map((v) => v.label);
    expect([seen('out'), seen('lit')]).toEqual([[], ['All back']]);
    controls.get('1.acapella').down();
    expect([seen('out'), seen('lit')]).toEqual([['Drums', 'Bass', 'Instru', 'Kick', 'Hi-hat'], ['Acapella']]);
    controls.get('1.instrumental').down();
    expect([seen('out'), seen('lit')]).toEqual([['Vocal'], []]);
  });
  test('a command that is held puts back exactly what was there', async () => {
    const { engine, desk, load } = makeBench();
    await load(0, 'practice-lift-the-lights');
    engine.setPart(0, 'hihat', false);
    const release = desk.scripts.run("only_stem 'vocal' while_pressed", { deck: 0 });
    expect(on(engine)).toEqual(['vocal']);
    release.release();
    expect(on(engine)).toEqual(['vocal', 'kick', 'bass', 'melody']);
  });
  test('the sandbox keeps the parts the room hears as they are', async () => {
    const { engine, sim, load } = makeBench();
    await load(0, 'practice-lift-the-lights');
    engine.play(0);
    engine.instrumental(0);
    const sent: string[] = [];
    const send = sim.send.bind(sim);
    sim.send = (player, command) => { if (player === 2 && command.type === 'stem') sent.push(`${command.stem} ${command.gain}`); send(player, command); };
    engine.enterSandbox();
    expect(sent).toEqual(['vocal 0', 'drums 1', 'bass 1', 'melody 1']);
  });
  test('a song in one piece is taken apart on request, plays on, and the desk says when it is ready', async () => {
    const own = { ...makeBench().library.get('practice-lift-the-lights')!, id: 'a', title: 'Mine', source: 'C:/mine.mp3' };
    const { engine, desk, library, controls } = makeBench([own]);
    let finish = (): void => undefined;
    const loader = { stems: { engine: { kind: 'gpu' }, ready: {} as Record<string, string> }, makeStems: () => new Promise<void>((done) => { finish = () => { loader.stems.ready.a = 'separated'; done(); }; }) };
    const queue: Queue = new StemQueue(library, loader as never, desk, { cancel: () => Promise.resolve(), pause: () => Promise.resolve() });
    desk.host = { ...desk.host, split: (id) => queue.ask(id) };
    controls.get('1.acapella').down();
    expect(desk.notice?.text).toBe('Load a song on this deck first.');
    await desk.load(0, 'a', { force: true });
    engine.play(0);
    controls.get('1.acapella').down();
    expect(desk.notice?.text).toContain('Taking Mine apart first.');
    controls.get('1.instrumental').down();
    expect(desk.notice?.text).toContain('still being taken apart');
    expect([queue.jobs.length, engine.decks[0].hasStems]).toEqual([1, false]);
    (desk as unknown as { source: { load: () => Promise<unknown> } }).source.load = () => Promise.resolve({ audio: silentAudio(own) });
    finish();
    await expect.poll(() => desk.notice?.text).toContain('Mine is in parts now.');
    expect(engine.decks[0]).toMatchObject({ hasStems: true, playing: true });
    controls.get('1.acapella').down();
    expect(on(engine)).toEqual(['vocal']);
  });
});

test('Load pressed many times in a row only does the work for the last press', async () => {
  const { engine, library } = makeBench();
  const loads: string[] = [];
  let now = 0, most = 0;
  const desk = new Desk(engine, library, { load: async (track) => { loads.push(track.id); most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; return { audio: silentAudio(track) }; } });
  const ids = [...library.tracks.keys()].slice(0, 6);
  const done = await Promise.all(Array.from({ length: 12 }, (_, i) => desk.load(0, ids[i % 6]!, { force: true })));
  expect(loads).toEqual([ids[5]]);
  expect(done).toEqual([...Array.from({ length: 11 }, () => false), true]);
  expect([engine.decks[0].track?.id, most, desk.busy, STEMS.length]).toEqual([ids[5], 1, false, 4]);
});

test('Load pressed again on the song that is on its way waits for it and does not start over', async () => {
  const { library, engine } = makeBench();
  let loads = 0;
  const desk = new Desk(engine, library, { load: async (track) => { loads++; await new Promise((r) => setTimeout(r, 5)); return { audio: silentAudio(track) }; } });
  const [first] = [...library.tracks.keys()];
  const press = (): Promise<boolean> => desk.load(1, first!, { force: true });
  const early = press();
  await new Promise((r) => setTimeout(r, 2));
  expect(await Promise.all([early, press(), press()])).toEqual([true, true, true]);
  expect(loads).toBe(1);
  // Once it is there, Load brings it back to its start as always.
  expect([await press(), loads]).toEqual([true, 2]);
});
