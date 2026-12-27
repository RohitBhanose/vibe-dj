import { describe, expect, test } from 'vitest';
import { padsOf, PAD_PAGES } from '@/desk/pads';
import { comboName, comboOf, DEFAULT_KEYS, keyMap } from '@/script/keys';
import { parse } from '@/script/parser';
import { repeats, Scripts } from '@/script/scripts';
import { ONLY_HERE, VERBS } from '@/script/verbs';
import { GRAMMAR, MOVING } from '@/ui/help';
import { makeBench } from './bench';

const ready = async () => { const b = makeBench(); await b.load(0, 'practice-glass-garden'); await b.load(1, 'practice-last-local'); return b; };

describe('C5 command parser', () => {
  test('reads decks, chains, units, strings, fractions and conditions', () => {
    expect(parse("deck 1 play & deck 2 pause")).toHaveLength(2);
    expect(parse('wait 4bt')).toMatchObject([{ call: { verb: 'wait', args: [{ kind: 'number', value: 4, unit: 'bt' }] } }]);
    expect(parse('loop_roll 1/4')).toMatchObject([{ call: { args: [{ value: 0.25 }] } }]);
    expect(parse('beatjump -4')).toMatchObject([{ call: { args: [{ value: -4, relative: true }] } }]);
    expect(parse("play ? pause : sync & play")).toMatchObject([{ type: 'if', yes: [{}], no: [{}, {}] }]);
    expect(parse("effect_active 'echo' on while_pressed")).toMatchObject([{ call: { hold: true, args: [{ kind: 'text', value: 'echo' }, { value: 'on' }] } }]);
  });
  test('every verb in the specification exists, and every example is a valid command', () => {
    const asked = 'play pause play_pause stop cue set_cue sync play_sync match_bpm loop loop_in loop_out loop_exit loop_half loop_double loop_roll beatjump hot_cue delete_cue pitch pitch_bend key_lock eq_low eq_mid eq_high gain filter level crossfader effect_active effect_slider backspin pfl slip_mode vinyl_mode mute_stem only_stem sampler_play record wait set get_var'.split(' ');
    for (const verb of asked) expect(VERBS[verb], verb).toBeDefined();
    for (const [name, verb] of Object.entries(VERBS)) if (verb.run) expect(Scripts.check(verb.example), `${name}: ${verb.example}`).toBeNull();
  });
  test('the names are the real ones, older names of ours still work, and an effect may be called by its slot', async () => {
    for (const verb of ONLY_HERE) expect(VERBS[verb]?.own, verb).toBe(true);
    expect(Object.values(VERBS).filter((v) => v.own)).toHaveLength(ONLY_HERE.length);
    expect(MOVING.flatMap((g) => g.rows).some(([, text]) => ONLY_HERE.every((v) => text.includes(v)))).toBe(true);
    const { desk, engine } = await ready();
    const was = engine.quantize;
    desk.scripts.run('quantize'); expect(engine.quantize).toBe(!was);
    desk.scripts.run('quantize_all'); expect(engine.quantize).toBe(was);
    desk.scripts.run("effect_active 1 'echo' on", { deck: 0 }); expect(engine.decks[0].effect).toMatchObject({ on: true, name: 'echo' });
    desk.scripts.run("effect_active 1 'echo' off", { deck: 0 }); expect(engine.decks[0].effect.on).toBe(false);
    desk.scripts.run("effect_active 2 'echo' on", { deck: 0 }); expect(desk.notice?.text).toContain('one effect slot');
    expect(engine.decks[0].effect.on).toBe(false);
  });
  test('every example on the help page runs', async () => {
    const { desk, engine, run } = await ready();
    for (const [script] of GRAMMAR) { desk.notice = null; expect(Scripts.check(script), script).toBeNull(); desk.scripts.run(script, { deck: 0 }); expect(desk.notice, script).toBeNull(); }
    run(1); engine.stop(0);
  });
  test('a wrong command gives a helpful sentence, never a silent failure', () => {
    const cases: [string, RegExp][] = [
      ['', /Write a command first/], ['lop 4', /Did you mean "loop"/], ['deck 3 play', /After "deck" comes 1 or 2/], ['deck 1', /Say what deck 1 should do/],
      ["effect_active 'echo", /without a partner/], ['(play', /never closed/], ['play pause', /does not know what to do with "pause"/], ['get_bpm', /only reads something/],
      ['wait', /Say how long to wait/], ['4 loop', /starts with a word/], ['get_bpm > 120', /needs a "\?"/], ['florble', /is not a command/],
    ];
    for (const [text, answer] of cases) expect(Scripts.check(text), text).toMatch(answer);
  });
  test('mistakes that only show while running reach him as a sentence too', async () => {
    const { desk } = await ready();
    const cases: [string, RegExp][] = [
      ["mute_stem 'guitar'", /"guitar" is not a stem.*'vocal'/], ['hot_cue 12', /There are 8/], ['beatjump', /needs a number of beats/], ["effect_active 'wobble'", /Choose 'echo'/],
      ["pad_page 'moon'", /no pad page/], ['pitch_range 12', /8, 16 and 50/], ['loop -0', /length above zero/],
    ];
    for (const [text, answer] of cases) { desk.notice = null; desk.scripts.run(text); expect(desk.notice, text).toMatchObject({ tone: 'warn', text: expect.stringMatching(answer) as unknown }); }
  });
});

describe('C5 commands on the desk', () => {
  test('chains, waits in beats and in time', async () => {
    const { desk, engine, run } = await ready();
    engine.play(0); run(1);
    desk.scripts.run('loop 4 & wait 4bt & loop_exit', { deck: 0 });
    expect(engine.decks[0].loop?.beats).toBe(4);
    run(1.8); expect(engine.decks[0].loop).not.toBeNull();
    run(0.3); expect(engine.decks[0].loop).toBeNull();
    desk.scripts.run('deck 2 level 0% & wait 500ms & deck 2 level 80%');
    run(0.45); expect(engine.decks[1].volume).toBe(0);
    run(0.1); expect(engine.decks[1].volume).toBeCloseTo(0.8);
  });
  test('conditions, variables and comparisons', async () => {
    const { desk, engine } = await ready();
    desk.scripts.run('deck 1 play ? deck 1 pause : deck 1 play'); expect(engine.decks[0].playing).toBe(true);
    desk.scripts.run('deck 1 play ? deck 1 pause : deck 1 play'); expect(engine.decks[0].playing).toBe(false);
    desk.scripts.run("set 'size' 8 & deck 1 play & deck 1 loop get_var 'size'"); expect(engine.decks[0].loop?.beats).toBe(8);
    desk.scripts.run("deck 1 get_bpm > 200 ? eq_low 0% : deck 1 eq_high 0%", { deck: 0 });
    expect(engine.decks[0].knobs).toMatchObject({ low: 0.5, high: 0 });
    desk.scripts.run("toggle 'mode' & var 'mode' ? deck 2 filter 80% : deck 2 filter 20%"); expect(engine.decks[1].knobs.filter).toBeCloseTo(0.8);
    desk.scripts.run("toggle 'mode' & var 'mode' ? deck 2 filter 80% : deck 2 filter 20%"); expect(engine.decks[1].knobs.filter).toBeCloseTo(0.2);
  });
  test('while_pressed puts everything back on release', async () => {
    const { desk, engine, run } = await ready();
    engine.play(0); run(0.5);
    const held = desk.scripts.run("eq_low 0% while_pressed & effect_active 'reverb' on while_pressed & only_stem 'drums' while_pressed", { deck: 0 });
    expect(engine.decks[0]).toMatchObject({ knobs: { low: 0 }, effect: { name: 'reverb', on: true }, stems: { vocal: false, drums: true } });
    held.release();
    expect(engine.decks[0]).toMatchObject({ knobs: { low: 0.5 }, effect: { on: false }, stems: { vocal: true, drums: true } });
  });
  test('tempo as percent, step and target, widening the range when needed', async () => {
    const { desk, engine } = await ready();
    desk.scripts.run('deck 1 pitch 104%'); expect(engine.decks[0].pitch).toBeCloseTo(4);
    desk.scripts.run('deck 1 pitch -0.5%'); expect(engine.decks[0].pitch).toBeCloseTo(3.5);
    desk.scripts.run('deck 1 pitch 140 bpm'); expect(engine.bpm(0)).toBeCloseTo(140, 6); expect(engine.decks[0].pitchRange).toBe(16);
  });
});

describe('C2 the keyboard of section 8', () => {
  const press = (combo: string) => DEFAULT_KEYS[combo]!;
  const bench = async () => { const b = await ready(); const down = (combo: string) => b.desk.hold(combo, press(combo), 0, true); const up = (combo: string) => b.desk.letGo(combo); return { ...b, down, up, tap: (c: string) => { down(c); up(c); } }; };

  test('all defaults are valid commands and every shortcut of the table is there', () => {
    for (const [combo, script] of Object.entries(DEFAULT_KEYS)) expect(Scripts.check(script), combo).toBeNull();
    const table = 'Digit1 Digit7 Digit2 Digit8 Digit3 Digit9 Digit4 Digit0 Digit5 Digit6 Minus Equal KeyQ KeyU KeyW KeyE KeyI KeyO KeyR KeyT KeyP BracketLeft KeyY BracketRight KeyA KeyS KeyD KeyF KeyJ KeyK KeyL Semicolon KeyZ KeyX KeyC KeyV KeyM Comma Period Slash KeyG Quote ArrowLeft ArrowRight ArrowUp ArrowDown'.split(' ');
    for (const code of table) expect(DEFAULT_KEYS[`Alt+${code}`], code).toBeDefined();
    expect(comboOf({ code: 'KeyQ', altKey: true, ctrlKey: false, shiftKey: false })).toBe('Alt+KeyQ');
    expect(comboName('Shift+Alt+Semicolon')).toBe('Shift+Alt+;');
  });
  test.each([[0, 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'KeyQ'], [1, 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'KeyU']] as const)('transport and loops on deck %i', async (deck, play, cue, stop, loop, half, double, sync) => {
    const { engine, run, down, up, tap } = await bench();
    const d = engine.decks[deck];
    tap(`Alt+${play}`); expect(d.playing).toBe(true); run(2);
    tap(`Alt+${loop}`); expect(d.loop?.beats).toBe(4);
    tap(`Alt+${half}`); expect(d.loop?.beats).toBe(2);
    tap(`Alt+${double}`); tap(`Alt+${double}`); expect(d.loop?.beats).toBe(8);
    tap(`Alt+${loop}`); expect(d.loop).toBeNull();
    tap(`Alt+${sync}`); expect(d.sync).toBe(true);
    tap(`Alt+${stop}`); expect(d.playing).toBe(false); expect(engine.position(deck)).toBeCloseTo(d.cue, 4);
    down(`Alt+${cue}`); run(0.5); expect(d.playing).toBe(true); up(`Alt+${cue}`); expect(d.playing).toBe(false);
  });
  test.each([[0, 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY'], [1, 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight']] as const)('nudge while held and tempo steps on deck %i', async (deck, back, forward, slower, faster, reset) => {
    const { engine, down, up, tap } = await bench();
    engine.play(deck);
    down(`Alt+${back}`); expect(engine.decks[deck].bend).toBeCloseTo(-0.03); up(`Alt+${back}`); expect(engine.decks[deck].bend).toBe(0);
    down(`Alt+${forward}`); expect(engine.decks[deck].bend).toBeCloseTo(0.03); up(`Alt+${forward}`); expect(engine.decks[deck].bend).toBe(0);
    tap(`Alt+${faster}`); tap(`Alt+${faster}`); expect(engine.decks[deck].pitch).toBeCloseTo(0.2);
    tap(`Alt+${slower}`); expect(engine.decks[deck].pitch).toBeCloseTo(0.1);
    tap(`Alt+${reset}`); expect(engine.decks[deck].pitch).toBe(0);
    expect(repeats(press(`Alt+${faster}`))).toBe(true); expect(repeats(press(`Alt+${forward}`))).toBe(false);
  });
  test('pads, pad pages, clearing, loading, crossfader glides, both tempos and the cut key', async () => {
    const { engine, desk, run, down, up, tap } = await bench();
    const keys: [0 | 1, string[]][] = [[0, ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyZ', 'KeyX', 'KeyC', 'KeyV']], [1, ['KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'KeyM', 'Comma', 'Period', 'Slash']]];
    for (const [deck, codes] of keys) {
      codes.forEach((code, i) => { engine.seek(deck, 2 + i * 3); tap(`Alt+${code}`); });
      expect(engine.decks[deck].hotCues.every(Boolean)).toBe(true);
      tap(`Shift+Alt+${codes[3]}`); expect(engine.decks[deck].hotCues[3]).toBeNull();
    }
    down('Alt+KeyA'); run(0.3); expect(engine.decks[0].playing).toBe(true); up('Alt+KeyA'); expect(engine.decks[0].playing).toBe(false);
    tap('Alt+KeyG'); expect(desk.padPage[0]).toBe('beatjump'); tap('Alt+Quote'); expect(desk.padPage[1]).toBe('beatjump');
    desk.browser.selected = 'practice-paper-boats';
    tap('Ctrl+ArrowLeft'); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(engine.decks[0].track?.title).toBe('Paper Boats');
    tap('Alt+ArrowLeft'); run(1.5); expect(engine.crossfader).toBe(0); tap('Alt+ArrowRight'); run(1.5); expect(engine.crossfader).toBe(1);
    tap('Alt+ArrowUp'); expect(engine.decks[0].pitch).toBeCloseTo(0.5); tap('Alt+ArrowDown'); expect(engine.decks[1].pitch).toBeCloseTo(0, 1);
    // The cut silences the deck under his hand and leaves the other one alone.
    engine.setCrossfader(0.5); desk.activeDeck = 1;
    const [left, right] = [engine.level(0), engine.level(1)];
    down('KeyN'); expect(engine.level(1)).toBe(0); expect(engine.level(0)).toBe(left); up('KeyN'); expect(engine.level(1)).toBe(right);
  });
  test('a locked control stays untouched and says when it comes', async () => {
    const { engine, desk, tap } = await bench();
    desk.setGear(1);
    tap('Alt+KeyQ'); expect(engine.decks[0].sync).toBe(false); expect(desk.notice?.text).toBe('Sync joins your desk in level 3.');
    desk.setGear(5, ['sync']);
    tap('Alt+KeyQ'); expect(engine.decks[0].sync).toBe(false); expect(desk.notice?.text).toMatch(/put away for this drill/);
  });
  test('own keys replace defaults, and an empty command switches one off', () => {
    const map = keyMap({ 'Alt+KeyQ': '', F5: 'deck 1 sync' });
    expect(map.has('Alt+KeyQ')).toBe(false); expect(map.get('F5')).toBe('deck 1 sync'); expect(map.get('Alt+KeyU')).toBe('deck 2 sync');
  });
});

test('every pad on every page is a valid command that changes something', async () => {
  for (const page of PAD_PAGES.filter((p) => p.id !== 'custom')) {
    for (let i = 0; i < 8; i++) {
      const { desk, engine, sim, run } = await ready();
      desk.setPadPage(0, page.id);
      const pad = padsOf(desk, page.id)[i]!;
      expect(Scripts.check(pad.script), pad.script).toBeNull();
      engine.play(0); run(17);
      if (pad.script === 'all_stems') engine.setStem(0, 'bass', false);
      if (pad.script.startsWith('all_stems')) engine.setStem(0, 'vocal', false);
      const before = JSON.stringify([engine.decks[0], sim.samples.length]) + Math.round(engine.position(0) * 4);
      desk.padDown(0, i);
      expect(JSON.stringify([engine.decks[0], sim.samples.length]) + Math.round(engine.position(0) * 4), `${page.name} ${i + 1}`).not.toBe(before);
      desk.padUp(0, i);
      run(2.2);
      expect(engine.decks[0].effect.on, `${page.name} ${i + 1} leaves no effect on`).toBe(false);
    }
  }
});
