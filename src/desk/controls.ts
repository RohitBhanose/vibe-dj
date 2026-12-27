import { KNOBS, type Knob } from '@/audio/engine';
import { clamp } from '@/shared/music';
import { DECKS, EFFECTS, STEMS, type DeckId } from '@/shared/types';
import type { Desk } from './desk';
import type { Gear } from './gear';

/**
 * One entry for everything he can touch on the desk. The screen, MIDI hardware, ghost hands and bots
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
      button('sync', 'sync', 'Sync', () => engine.setSync(deck, !state().sync), () => state().sync);
      slide('volume', 'volume', 'Volume', () => state().volume, (v) => engine.setVolume(deck, v), 1);
      for (const knob of KNOBS) slide(knob, knob, KNOB_LABELS[knob], () => state().knobs[knob], (v) => engine.setKnob(deck, knob, v), 0.5);
      button('pfl', 'pfl', 'PFL', () => engine.setPfl(deck, !state().pfl), () => state().pfl);
      // Down is faster, as on real decks, so 1 is the fastest end.
      slide('pitch', 'pitch', 'Tempo', () => 0.5 + clamp(state().pitch / state().pitchRange, -1, 1) / 2, (v) => engine.setPitch(deck, (v - 0.5) * 2 * state().pitchRange), 0.5, 0.005);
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

      for (const effect of EFFECTS) button(`fx-${effect}`, 'effect', effect[0]!.toUpperCase() + effect.slice(1), () => engine.setEffect(deck, { name: effect, on: !(state().effect.on && state().effect.name === effect) }), () => state().effect.on && state().effect.name === effect);
      slide('fxamount', 'effect', 'Effect amount', () => state().effect.amount, (v) => engine.setEffect(deck, { amount: v }), 0.6);
      slide('fxlength', 'effect', 'Effect length', () => lengthPosition(state().effect.length), (v) => engine.setEffect(deck, { length: lengthAt(v) }), lengthPosition(0.75), 1 / (EFFECT_LENGTHS.length - 1));
      button('backspin', 'backspin', 'Backspin', () => engine.backspin(deck), () => state().mode === 'spin');
      button('brake', 'brake', 'Brake', () => engine.brake(deck), () => state().mode === 'brake');
      button('echoout', 'echoout', 'Echo Out', () => engine.echoOut(deck), () => state().echoOut);

      for (let i = 0; i < 8; i++) hold(`pad${i + 1}`, i === 0 ? 'hotcue' : 'hotcues', `Pad ${i + 1}`, () => desk.padDown(deck, i), () => desk.padUp(deck, i));
      button('padpage', 'hotcues', 'Next pad page', () => desk.nextPadPage(deck));
      for (const stem of STEMS) button(`stem-${stem}`, 'stems', `Mute ${stem}`, () => engine.setStem(deck, stem, !state().stems[stem]), () => !state().stems[stem]);
    }
    const shared = (id: string, gear: Gear, label: string, get: () => number, set: (v: number) => void, rest: number): void =>
      this.add({ ...blank, id, deck: null, gear, label, kind: 'slide', get, set, rest, step: 0.02 });
    const press = (id: string, gear: Gear, label: string, down: () => void, lit: () => boolean): void =>
      this.add({ ...blank, id, deck: null, gear, label, kind: 'button', down, lit });
    shared('crossfader', 'crossfader', 'Crossfader', () => engine.crossfader, (v) => engine.setCrossfader(v), 0.5);
    shared('master', 'master', 'Master', () => engine.master, (v) => engine.setMaster(v), 0.5);
    shared('preview', 'preview', 'Preview', () => engine.previewLevel, (v) => engine.setPreviewLevel(v), 0.8);
    press('curve', 'curve', 'Crossfader curve', () => desk.setCurve(engine.curve === 'smooth' ? 'scratch' : 'smooth'), () => engine.curve === 'scratch');
    // Two outputs only makes sense once he has chosen a second device in the settings.
    press('output', 'output', 'Output', () => desk.setOutput(engine.output === 'split' ? 'speakers' : engine.output === 'speakers' && desk.settings.previewDevice ? 'two' : 'split'), () => engine.output !== 'speakers');
    press('quantize', 'quantize', 'Quantize', () => engine.setQuantize(!engine.quantize), () => engine.quantize);
    press('record', 'record', 'Record', () => desk.toggleRecording(), () => desk.recording);
    press('sandbox', 'sandbox', 'Sandbox', () => desk.toggleSandbox(), () => engine.sandbox !== null);
    press('mic', 'mic', 'Microphone', () => desk.toggleMicrophone(), () => desk.microphone);
  }

  private add(control: Control): void { this.map.set(control.id, control); }

  get(id: string): Control {
    const control = this.map.get(id);
    if (!control) throw new Error(`There is no control called ${id}`);
    return control;
  }

  /** On his desk right now, at his level and in this drill. */
  visible(id: string): boolean {
    const control = this.map.get(id);
    return control !== undefined && this.desk.can(control.gear);
  }
}
