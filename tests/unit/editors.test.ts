import { describe, expect, test } from 'vitest';
import { GridEditor } from '@/desk/grid-editor';
import { addTo, EMPTY_PLAN, moved, orderOf, without } from '@/desk/plan';
import { StemQueue } from '@/desk/stem-queue';
import { Coach } from '@/judge/coach';
import { Judge } from '@/judge/judge';
import { MixLog } from '@/judge/mix-log';
import { actionName, comboName, comboOf, keyMap, keyProblem, moveKey, resetKey, withoutKey, type KeyLike } from '@/script/keys';
import { MIX } from '@/shared/tuning';
import type { Track } from '@/shared/types';
import { MidiLink } from '@/ui/midi-link';
import { makeBench } from './bench';

const key = (code: string, held: Partial<KeyLike> = {}): KeyLike => ({ code, altKey: false, ctrlKey: false, shiftKey: false, ...held });

describe('C5 the key editor', () => {
  test('a moved key leaves its old place, names what it pushed out, and comes home', () => {
    const { own, lost } = moveKey({}, 'deck 2 sync', 'Alt+Digit4');
    expect(lost).toBe('deck 1 loop');
    const map = keyMap(own);
    expect(map.get('Alt+Digit4')).toBe('deck 2 sync');
    expect(map.has('Alt+KeyU')).toBe(false);
    expect([...map.values()]).not.toContain('deck 1 loop');
    const back = resetKey(own, 'deck 2 sync');
    expect(keyMap(back).get('Alt+KeyU')).toBe('deck 2 sync');
    expect(keyMap(back).get('Alt+Digit4')).toBe('deck 1 loop');
    expect(moveKey(own, 'deck 2 sync', 'Alt+KeyU').own).toEqual({});
  });
  test('a command can lose every key, also one he chose himself', () => {
    const own = moveKey({}, 'deck 1 loop 8', 'Ctrl+KeyB').own;
    expect(keyMap(withoutKey(own, 'deck 1 loop 8')).has('Ctrl+KeyB')).toBe(false);
    expect([...keyMap(withoutKey({}, 'deck 1 play_pause')).values()]).not.toContain('deck 1 play_pause');
  });
  test('keys that Windows, writing or the screen need are refused with a reason', () => {
    for (const held of ['AltLeft', 'ShiftRight', 'ControlLeft']) expect(keyProblem(key(held))).toBe('');
    for (const bad of [key('F4', { altKey: true }), key('KeyL', { metaKey: true }), key('KeyC', { ctrlKey: true }), key('Space'), key('Tab'), key('F10')]) expect(keyProblem(bad)!.length).toBeGreaterThan(20);
    for (const good of [key('KeyH', { altKey: true }), key('F6'), key('KeyB'), key('Space', { ctrlKey: true })]) expect(keyProblem(good)).toBeNull();
    expect(comboName(comboOf(key('BracketLeft', { altKey: true, shiftKey: true })))).toBe('Shift+Alt+[');
    expect(actionName('deck 2 pitch_bend -3%')).toBe('Nudge back, deck 2');
    expect(actionName('deck 1 loop 8')).toBe('deck 1 loop 8');
  });
});

test('C5 MIDI: hardware is learned by moving it, and a known controller plays at once', () => {
  const { desk, controls, engine } = makeBench();
  const link = new MidiLink(controls, desk);
  const plug = (): void => { (link as unknown as { access: unknown }).access = { inputs: new Map([['a', { name: 'Box', state: 'connected', onmidimessage: null }]]) }; (link as unknown as { look(): void }).look(); };
  plug();
  link.learn('Box', '2.high');
  for (const v of [50, 52]) link.message('Box', [0xb0, 7, v]);
  expect(desk.settings.midi).toEqual([]);
  link.message('Box', [0xb0, 7, 54]);
  expect(desk.settings.midi[0]).toMatchObject({ device: 'Box', bindings: [{ control: '2.high', kind: 'knob', data: 7 }] });
  // One piece of hardware moves one control. Learning it again takes it over.
  link.learn('Box', '2.low');
  for (const v of [50, 52, 54]) link.message('Box', [0xb0, 7, v]);
  expect(desk.settings.midi[0]!.bindings.map((b) => b.control)).toEqual(['2.low']);
  link.message('Box', [0xf8]);
  expect(link.last?.text).toBe('176 7 54');
  link.devices.clear(); plug();
  link.message('Box', [0xb0, 7, 127]);
  expect(engine.decks[1].knobs.low).toBe(1);
});

test('the plan keeps one place for each song and moves songs across its parts', () => {
  let plan = addTo(addTo(addTo(EMPTY_PLAN, 'opening', 'a'), 'opening', 'b'), 'rise', 'c');
  expect(orderOf(plan)).toEqual(['a', 'b', 'c']);
  plan = moved(plan, 'a', 1); expect(plan.opening).toEqual(['b', 'a']);
  plan = moved(plan, 'a', 1); expect(plan).toMatchObject({ opening: ['b'], rise: ['a', 'c'] });
  plan = moved(plan, 'a', -1); expect(plan).toMatchObject({ opening: ['b', 'a'], rise: ['c'] });
  expect(moved(plan, 'b', -1)).toBe(plan);
  expect(orderOf(addTo(plan, 'close', 'b'))).toEqual(['a', 'c', 'b']);
  expect(orderOf(without(plan, 'c'))).toEqual(['b', 'a']);
});

test('C4 a list opens in the order he gave it, and moving a song shows', () => {
  const { desk, library } = makeBench();
  const list = library.addList('Tonight', 'list');
  library.addToList(list.id, ['practice-last-local', 'practice-chai-and-chrome', 'practice-glass-garden']);
  const shown = (): string[] => { const b = desk.browser; return library.view(b.list, b.search, b.sort, b.down).map((t) => t.title); };
  desk.browse({ list: list.id });
  expect(shown()).toEqual(['Last Local', 'Chai and Chrome', 'Glass Garden']);
  library.moveInList(list.id, 'practice-glass-garden', -1);
  expect(shown()).toEqual(['Last Local', 'Glass Garden', 'Chai and Chrome']);
  desk.browse({ sort: 'title' });
  expect(shown()).toEqual(['Chai and Chrome', 'Glass Garden', 'Last Local']);
  desk.browse({ list: null });
  expect(desk.browser.sort).toBe('title');
  desk.browse({ list: list.id }); desk.browse({ list: null });
  expect(desk.browser.sort).toBe('title');
});

test('B3 tapping corrects for the time the sound needs to reach his ears', async () => {
  const { desk, engine, load, run } = makeBench();
  await load(0, 'practice-lift-the-lights');
  desk.host = { ...desk.host, lag: () => 0.2 };
  engine.seek(0, 20); engine.play(0);
  const editor = new GridEditor(desk, 0);
  const truth = engine.grid(0)!;
  editor.shift(120);
  // He hears each beat 0.2 s late and taps on what he hears.
  for (let i = 0; i < 8; i++) {
    const heard = (): number => engine.position(0) - 0.2;
    const goal = truth.anchors[0]!.time + ((44 + i) * 60) / truth.bpm;
    while (heard() < goal) run(0.001);
    editor.tap();
  }
  const { bpm, anchors } = engine.grid(0)!;
  expect(bpm).toBe(124);
  const off = ((anchors[0]!.time - truth.anchors[0]!.time) * bpm) / 60;
  expect(Math.abs(off - Math.round(off)) * (60 / bpm)).toBeLessThan(0.004);
});

test('a backspin lasts two beats of the song, so that the next one comes in without a hole', async () => {
  for (const [slug, seconds] of [['night-bus-home', 120 / 88], ['last-local', 1.1]] as const) {
    const { engine, load, run } = makeBench();
    await load(0, `practice-${slug}`);
    engine.seek(0, 40); engine.play(0); run(1);
    engine.backspin(0);
    run(seconds - 0.05); expect(engine.decks[0].mode, slug).toBe('spin');
    run(0.12); expect(engine.decks[0].playing, slug).toBe(false);
  }
});

test('clipping that goes on is counted again and again, a short burst once', () => {
  const { engine, library } = makeBench();
  const judge = new Judge(engine);
  const log = new MixLog(engine, judge, library, new Coach());
  log.clips.push(1, 1.1, 1.2, 1.5);
  expect(log.bursts).toBe(1);
  for (let t = 1.5; t < 1 + MIX.clipBurst * 3; t += 0.5) log.clips.push(t);
  expect(log.bursts).toBe(3);
  log.end();
});

describe('B5 the stem queue', () => {
  const own = (id: string): Track => ({ ...makeBench().library.get('practice-glass-garden')!, id, title: id, source: `C:/music/${id}.mp3` });
  const settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  test('works one song at a time, waits during a gig, keeps failures with their reason, and can be cancelled', async () => {
    const { desk, library } = makeBench([own('a'), own('b'), own('c')]);
    const ends: Record<string, (error?: Error) => void> = {};
    const bridge = { cancelled: 0, paused: false, cancel() { this.cancelled++; return Promise.resolve(); }, pause(on: boolean) { this.paused = on; return Promise.resolve(); } };
    const loader = { stems: { ready: { c: 'separated' } }, makeStems: (t: Track) => new Promise<void>((done, fail) => { ends[t.id] = (e) => { if (e) fail(e); else done(); }; }) };
    const queue = new StemQueue(library, loader as never, desk, bridge);
    expect(queue.add(['a', 'b', 'c', 'practice-glass-garden', 'a'])).toBe(2);
    expect(queue.jobs.map((j) => [j.id, j.state])).toEqual([['a', 'working'], ['b', 'waiting']]);
    queue.setPaused(true);
    ends.a!(); await settle();
    expect(bridge.paused).toBe(true);
    expect(queue.jobs.map((j) => [j.id, j.state])).toEqual([['b', 'waiting']]);
    queue.setPaused(false); await settle();
    expect(queue.jobs[0]!.state).toBe('working');
    ends.b!(new Error('No room on the disk')); await settle();
    expect(queue.jobs[0]).toMatchObject({ id: 'b', state: 'failed', note: 'No room on the disk' });
    queue.add(['b']); await settle();
    expect(queue.jobs).toHaveLength(1);
    queue.cancelAll();
    expect([queue.jobs.length, bridge.cancelled]).toEqual([0, 1]);
  });
  test('a separator that fails leaves its reason, and the rough split it made instead reaches the deck', async () => {
    const { desk, library } = makeBench([own('a')]);
    const loader = { stems: { engine: { kind: 'gpu' }, ready: {} as Record<string, string> }, makeStems: () => { loader.stems.ready.a = 'rough'; return Promise.reject(new Error('Out of memory')); } };
    const queue = new StemQueue(library, loader as never, desk, { cancel: () => Promise.resolve(), pause: () => Promise.resolve() });
    await desk.load(0, 'a', { force: true });
    const seen: number[] = [];
    desk.refresh = (deck) => { seen.push(deck); return Promise.resolve(true); };
    queue.add(['a']); await settle();
    expect(queue.jobs).toMatchObject([{ id: 'a', state: 'failed', note: 'Out of memory' }]);
    expect(seen).toEqual([0]);
    expect(queue.lacks('a')).toBe(true);
  });
  test('a rough split can be made anew once the separator is there, and not before', () => {
    const { desk, library } = makeBench([own('a'), own('b')]);
    const loader = { stems: { engine: { kind: 'rough' }, ready: { a: 'rough', b: 'separated' } }, makeStems: () => new Promise<void>(() => undefined) };
    const queue = new StemQueue(library, loader as never, desk, { cancel: () => Promise.resolve(), pause: () => Promise.resolve() });
    expect(queue.add(['a', 'b'])).toBe(0);
    loader.stems.engine.kind = 'gpu';
    expect(queue.add(['a', 'b'])).toBe(1);
    expect(queue.jobs.map((j) => j.id)).toEqual(['a']);
  });
});
