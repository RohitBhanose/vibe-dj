import { KNOBS, type Knob } from '@/audio/engine';
import { clamp } from '@/shared/music';
import { SYNC } from '@/shared/tuning';
import { DECKS, EFFECTS, type DeckId } from '@/shared/types';
import type { Desk } from './desk';
import { GEAR, type Gear } from './gear';
import type { BeatFix, GridEditor } from './grid-editor';
import { PART_NAMES, PARTS } from './plan';
import { PAD_PAGES } from './pads';

/**
 * One entry for everything the player can touch on the desk. The screen, MIDI hardware, ghost hands and bots
 * all move these, so a control that works for one works for all.
 */
export interface Control {
  id: string;
  deck: DeckId | null;
  gear: Gear;
  label: string;
  /** `button` acts on press, `hold` on press and release, `slide` has a position from 0 to 1, `wheel` turns without end. */
  kind: 'button' | 'hold' | 'slide' | 'wheel';
  down(): void;
  up(): void;
  lit(): boolean;
  get(): number;
  set(value: number): void;
  /** Where a double click puts it. */
  rest: number;
  /** One step of the mouse wheel or an arrow key. */
  step: number;
  /** For wheels: a turn by this many steps of a cheap encoder. */
  turn(steps: number): void;
}

const nothing = (): void => undefined;
const blank = { down: nothing, up: nothing, lit: () => false, get: () => 0, set: nothing, rest: 0, step: 0, turn: nothing };

export const EFFECT_LENGTHS = [1 / 8, 1 / 4, 3 / 8, 1 / 2, 3 / 4, 1, 1.5, 2, 4] as const;
/** Slider position to a musical length in beats, and back. */
export const lengthAt = (v: number): number => EFFECT_LENGTHS[Math.round(clamp(v, 0, 1) * (EFFECT_LENGTHS.length - 1))]!;
export const lengthPosition = (length: number): number => {
  let best = 0;
  EFFECT_LENGTHS.forEach((l, i) => { if (Math.abs(Math.log(l / length)) < Math.abs(Math.log(EFFECT_LENGTHS[best]! / length))) best = i; });
  return best / (EFFECT_LENGTHS.length - 1);
};

const KNOB_LABELS: Record<Knob, string> = { gain: 'Gain', high: 'High', mid: 'Mid', low: 'Low', filter: 'Filter' };

export class Controls {
  readonly map = new Map<string, Control>();

  constructor(private readonly desk: Desk) {
    const { engine } = desk;
    for (const deck of DECKS) {
      const state = () => engine.decks[deck];
      const n = deck + 1;
      const button = (name: string, gear: Gear, label: string, down: () => void, lit: () => boolean = () => false): void =>
        this.add({ ...blank, id: `${n}.${name}`, deck, gear, label, kind: 'button', down, lit });
      const hold = (name: string, gear: Gear, label: string, down: () => void, up: () => void, lit: () => boolean = () => false): void =>
        this.add({ ...blank, id: `${n}.${name}`, deck, gear, label, kind: 'hold', down, up, lit });
      const slide = (name: string, gear: Gear, label: string, get: () => number, set: (v: number) => void, rest: number, step = 0.02): void =>
        this.add({ ...blank, id: `${n}.${name}`, deck, gear, label, kind: 'slide', get, set, rest, step });

      button('load', 'load', 'Load', () => { void desk.loadSelected(deck); });
      button('play', 'play', 'Play', () => engine.playPause(deck), () => state().playing);
      hold('cue', 'cue', 'Cue', () => engine.cueDown(deck), () => engine.cueUp(deck), () => state().track !== null && !state().playing);
      button('stop', 'stop', 'Stop', () => engine.stop(deck));
      button('sync', 'sync', 'Sync', () => {
        engine.setSync(deck, !state().sync);
        const change = Math.round(state().pitch);
        if (state().sync && Math.abs(change) > SYNC.strange) desk.tell(`Sync ${change < 0 ? 'slows this song down' : 'speeds this song up'} by ${Math.abs(change)}% to match the other one. That much sounds strange.`);
      }, () => state().sync);
      button('beat', 'beat', 'Beat off? Put it right', () => desk.openBeat(deck), () => desk.fix?.deck === deck);
      slide('volume', 'volume', 'Volume', () => state().volume, (v) => engine.setVolume(deck, v), 1);
      for (const knob of KNOBS) slide(knob, knob, KNOB_LABELS[knob], () => state().knobs[knob], (v) => engine.setKnob(deck, knob, v), 0.5);
      button('pfl', 'pfl', 'PFL', () => engine.setPfl(deck, !state().pfl), () => state().pfl);
      // Down is faster, as on real decks, so 1 is the fastest end.
      this.add({
        ...blank, id: `${n}.pitch`, deck, gear: 'pitch', label: 'Tempo', kind: 'slide', rest: 0.5,
        get: () => 0.5 + clamp(state().pitch / state().pitchRange, -1, 1) / 2, set: (v) => engine.setPitch(deck, (v - 0.5) * 2 * state().pitchRange),
        // One notch of the wheel is 0.08% in every range, so that a wide range can be set as exactly as a narrow one.
        get step() { return 0.04 / state().pitchRange; },
      });
      button('range', 'range', 'Tempo range', () => engine.setPitchRange(deck, state().pitchRange === 8 ? 16 : state().pitchRange === 16 ? 50 : 8));
      hold('nudge-', 'nudge', 'Nudge back', () => engine.nudge(deck, -1), () => engine.nudge(deck, 0));
      hold('nudge+', 'nudge', 'Nudge forward', () => engine.nudge(deck, 1), () => engine.nudge(deck, 0));
      this.add({ ...blank, id: `${n}.jog`, deck, gear: 'jog', label: 'Jog wheel', kind: 'wheel', turn: (steps) => engine.slide(deck, steps * 0.004) });
      button('keylock', 'keylock', 'Key lock', () => engine.setKeyLock(deck, !state().keyLock), () => state().keyLock);
      button('slip', 'slip', 'Slip', () => engine.setSlip(deck, !state().slip), () => state().slip);
      button('vinyl', 'vinyl', 'Vinyl', () => engine.setVinyl(deck, !state().vinyl), () => state().vinyl);

      button('loop', 'loop', 'Loop', () => engine.loop(deck), () => state().loop !== null);
      button('loophalf', 'loop', 'Halve loop', () => engine.resizeLoop(deck, 0.5));
      button('loopdouble', 'loop', 'Double loop', () => engine.resizeLoop(deck, 2));
      button('loopin', 'loop', 'Loop in', () => engine.loopIn(deck), () => state().loopIn !== null);
      button('loopout', 'loop', 'Loop out', () => engine.loopOut(deck));

      button('acapella', 'stems', 'Acapella', () => desk.voiceOnly(deck), () => state().hasStems && engine.hears(deck, ['vocal']));
      button('instrumental', 'stems', 'Instrumental', () => desk.voiceOut(deck), () => state().hasStems && engine.hears(deck, ['drums', 'bass', 'melody']));

      for (const effect of EFFECTS) button(`fx-${effect}`, 'effect', effect[0]!.toUpperCase() + effect.slice(1), () => engine.setEffect(deck, { name: effect, on: !(state().effect.on && state().effect.name === effect) }), () => state().effect.on && state().effect.name === effect);
      slide('fxamount', 'effect', 'Effect amount', () => state().effect.amount, (v) => engine.setEffect(deck, { amount: v }), 0.6);
      slide('fxlength', 'effect', 'Effect length', () => lengthPosition(state().effect.length), (v) => engine.setEffect(deck, { length: lengthAt(v) }), lengthPosition(0.75), 1 / (EFFECT_LENGTHS.length - 1));
      button('backspin', 'backspin', 'Backspin', () => engine.backspin(deck), () => state().mode === 'spin');
      button('brake', 'brake', 'Brake', () => engine.brake(deck), () => state().mode === 'brake');
      button('echoout', 'echoout', 'Echo Out', () => engine.echoOut(deck), () => state().echoOut);

      for (let i = 0; i < 8; i++) hold(`pad${i + 1}`, i === 0 ? 'hotcue' : 'hotcues', `Pad ${i + 1}`, () => desk.padDown(deck, i), () => desk.padUp(deck, i));
      button('padpage', 'hotcues', 'Next pad page', () => desk.nextPadPage(deck));
    }
    const shared = (id: string, gear: Gear, label: string, get: () => number, set: (v: number) => void, rest: number): void =>
      this.add({ ...blank, id, deck: null, gear, label, kind: 'slide', get, set, rest, step: 0.02 });
    const press = (id: string, gear: Gear, label: string, down: () => void, lit: () => boolean): void =>
      this.add({ ...blank, id, deck: null, gear, label, kind: 'button', down, lit });
    shared('crossfader', 'crossfader', 'Crossfader', () => engine.crossfader, (v) => engine.setCrossfader(v), 0.5);
    shared('master', 'master', 'Master', () => engine.master, (v) => engine.setMaster(v), 0.5);
    shared('preview', 'preview', 'Preview', () => engine.previewLevel, (v) => engine.setPreviewLevel(v), 0.8);
    press('curve', 'curve', 'Crossfader curve', () => desk.setCurve(engine.curve === 'smooth' ? 'scratch' : 'smooth'), () => engine.curve === 'scratch');
    // Two outputs only makes sense once the player has chosen a second device in the settings.
    press('output', 'output', 'Output', () => desk.setOutput(engine.output === 'split' ? 'speakers' : engine.output === 'speakers' && desk.settings.previewDevice ? 'two' : 'split'), () => engine.output !== 'speakers');
    press('quantize', 'quantize', 'Quantize', () => engine.setQuantize(!engine.quantize), () => engine.quantize);
    press('record', 'record', 'Record', () => desk.toggleRecording(), () => desk.recording);
    press('sandbox', 'sandbox', 'Sandbox', () => desk.toggleSandbox(), () => engine.sandbox !== null);
    press('mic', 'mic', 'Microphone', () => desk.toggleMicrophone(), () => desk.microphone);
    press('limiter', 'limiter', 'Limiter', () => desk.setLimiter(!desk.settings.limiter), () => desk.settings.limiter);
    const off = (): boolean => false;

    press('grid-open', 'grid', 'Edit beatgrid', () => { const deck = DECKS.find((d) => engine.decks[d].track?.id === desk.browser.selected) ?? desk.activeDeck; desk.openGrid(deck); }, off);
    const grid = (id: string, label: string, run: (g: GridEditor) => void, lit: () => boolean = off): void => press(`grid-${id}`, 'grid', label, () => { if (desk.grid) { run(desk.grid); desk.changed(); } }, lit);
    grid('halve', 'Halve the tempo', (g) => g.halve());
    grid('double', 'Double the tempo', (g) => g.double());
    grid('tap', 'Tap the tempo', (g) => { g.tap(); });
    grid('one', 'Beat 1 is here', (g) => g.oneIsHere());
    grid('back5', 'Grid 5 ms earlier', (g) => g.shift(-5));
    grid('back1', 'Grid 1 ms earlier', (g) => g.shift(-1));
    grid('forward1', 'Grid 1 ms later', (g) => g.shift(1));
    grid('forward5', 'Grid 5 ms later', (g) => g.shift(5));
    grid('anchor', 'Pin this beat', (g) => g.anchorHere());
    grid('clear', 'Remove the pins', (g) => g.clearAnchors());
    grid('click', 'Click over the song', (g) => { g.metronome = !g.metronome; }, () => desk.grid?.metronome === true);
    grid('checked', 'Mark as checked', (g) => desk.checkGrid(g.deck), () => desk.grid !== null && engine.decks[desk.grid.deck].track?.gridChecked === true);
    grid('close', 'Close the beatgrid editor', () => desk.closePanel());

    const fix = (id: string, label: string, run: (f: BeatFix) => void, lit: () => boolean = off): void => press(`beat-${id}`, 'beat', label, () => { if (desk.fix) { run(desk.fix); desk.changed(); } }, lit);
    fix('play', 'Play or pause the song', (f) => engine.playPause(f.deck), () => desk.fix !== null && engine.decks[desk.fix.deck].playing);
    fix('tap', 'Tap on every beat', (f) => { f.tap(); });
    fix('one', 'This is beat 1', (f) => f.one());
    fix('half', 'The click falls between the beats', (f) => f.halfBeat());
    fix('slower', 'Half as many clicks', (f) => f.halve());
    fix('faster', 'Twice as many clicks', (f) => f.double());
    fix('undo', 'Back to how it was', (f) => f.undo());
    fix('done', 'Sounds right', (f) => f.done());

    press('pad-save', 'custom', 'Save this pad', () => { desk.savePad(); }, off);
    press('pad-empty', 'custom', 'Empty this pad', () => desk.emptyPad(), off);
    press('pad-close', 'custom', 'Close the pad editor', () => desk.closePanel(), off);
    press('keys-open', 'keys', 'Your keys', () => desk.openPanel('keys'), () => desk.panel === 'keys');
    press('midi-open', 'midi', 'MIDI controller', () => desk.openPanel('midi'), () => desk.panel === 'midi');
    press('plan-open', 'plan', 'Plan', () => { desk.planOpen = !desk.planOpen; desk.changed(); }, () => desk.planOpen);
    for (const part of PARTS) press(`plan-${part}`, 'plan', `Add to ${PART_NAMES[part].name.toLowerCase()}`, () => desk.planAdd(part), off);
  }

  private add(control: Control): void { this.map.set(control.id, control); }

  get(id: string): Control {
    const control = this.map.get(id);
    if (!control) throw new Error(`There is no control called ${id}`);
    return control;
  }

  /** Everything the player can reach for the first time at a level, for the glow around new gear. */
  joining(level: number): string[] {
    const more = [...level === GEAR.waves ? ['waves', '1.counter', '2.counter'] : [], ...PAD_PAGES.filter((p) => GEAR[p.gear] === level).flatMap((p) => DECKS.map((d) => `${d + 1}.page-${p.id}`)), ...level === GEAR.lists ? ['list-add', 'filter-add', 'energy'] : []];
    return [...[...this.map.values()].filter((c) => GEAR[c.gear] === level).map((c) => c.id), ...more];
  }

  /** On the desk right now, at the player's level and in this drill. */
  visible(id: string): boolean {
    const control = this.map.get(id);
    return control !== undefined && this.desk.can(control.gear);
  }
}
