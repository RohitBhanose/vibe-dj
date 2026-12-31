import type { Knob } from '@/audio/engine';
import { PITCH_RANGES } from '@/audio/engine';
import type { Desk } from '@/desk/desk';
import type { Gear } from '@/desk/gear';
import { PAD_PAGES, type PadPage } from '@/desk/pads';
import { clamp } from '@/shared/music';
import { DRUMS, EFFECTS, other, STEMS, type DeckId, type EffectName, type PartName } from '@/shared/types';
import { ScriptError, type Arg, type Call } from './parser';

export type Value = number | string | boolean;
export interface VerbContext { desk: Desk; deck: DeckId; args: Arg[]; call: Call; vars: Map<string, Value>; resolve: (arg: Arg) => Arg }
/** What puts things back when the key or pad is let go. */
export type Undo = (() => void) | undefined;

export interface Verb {
  example: string;
  about: string;
  gear: Gear | null;
  /** Acts on press and release without being told, like the real button. */
  holds?: boolean;
  /** Belongs to the whole desk instead of one deck. */
  shared?: boolean;
  /** Only this app knows it. Every other command has the same name in the big programs. */
  own?: boolean;
  run?: (c: VerbContext) => Undo;
  get?: (c: VerbContext) => Value;
}

const PARTS: readonly PartName[] = [...STEMS, ...DRUMS];

// ---- reading arguments, with sentences for mistakes

const fail = (c: VerbContext, message: string): never => { throw new ScriptError(`${message} Example: ${VERBS[c.call.verb]!.example}`); };
const arg = (c: VerbContext, index: number): Arg | undefined => (c.args[index] ? c.resolve(c.args[index]) : undefined);

function number(c: VerbContext, index: number, what: string): Extract<Arg, { kind: 'number' }> {
  const a = arg(c, index);
  if (a?.kind !== 'number') return fail(c, `"${c.call.verb}" needs ${what}.`);
  return a;
}
/** Every part of the song back to how it is now. */
function keepParts(c: VerbContext): () => void {
  const { engine } = c.desk;
  const was = PARTS.map((part) => [part, engine.partOn(c.deck, part)] as const);
  // The drums come first, because the kick and the hi-hat have the last word.
  return () => { for (const [part, on] of was) if (engine.partOn(c.deck, part) !== on) engine.setPart(c.deck, part, on); };
}
const optional = (c: VerbContext, index: number): number | null => { const a = arg(c, index); return a?.kind === 'number' ? a.value : null; };

function slot(c: VerbContext, index: number, what: string): number {
  const n = number(c, index, `${what} from 1 to 8`).value;
  if (!Number.isInteger(n) || n < 1 || n > 8) fail(c, `There are 8, so ${what} goes from 1 to 8.`);
  return n - 1;
}

function name<T extends string>(c: VerbContext, index: number, choices: readonly T[], what: string): T {
  const a = arg(c, index);
  const given = a && a.kind !== 'number' && a.kind !== 'query' ? a.value.toLowerCase() : null;
  const found = choices.find((x) => x === given || `${x}s` === given || (given === 'vocals' && x === 'vocal'));
  if (!found) return fail(c, `${given ? `"${given}" is not ${what}. ` : `"${c.call.verb}" needs ${what}. `}Choose ${choices.map((x) => `'${x}'`).join(', ')}.`);
  return found;
}

/** on, off, or the opposite of now. */
function flag(c: VerbContext, index: number, now: boolean): boolean {
  const a = arg(c, index);
  if (!a) return !now;
  if (a.kind === 'number') return a.value > 0;
  if (a.kind === 'query' || !['on', 'off', 'toggle'].includes(a.value)) return fail(c, `"${a.kind === 'query' ? 'that' : a.value}" should be on, off or toggle.`);
  return a.value === 'toggle' ? !now : a.value === 'on';
}

/** A position from 0 to 1, given as 80% or as a step such as +5%. */
function position(c: VerbContext, index: number, now: number): number {
  const a = number(c, index, 'a position in percent');
  const v = a.unit === '%' || Math.abs(a.value) > 1 ? a.value / 100 : a.value;
  return clamp(a.relative ? now + v : v, 0, 1);
}

// ---- building blocks

const percent = (v: number): string => `${Math.round(v * 100)}%`;

const toggle = (gear: Gear, about: string, example: string, get: (c: VerbContext) => boolean, set: (c: VerbContext, on: boolean) => void, shared = false): Verb => ({
  gear, about, example, shared, get,
  run: (c) => { const was = get(c); set(c, flag(c, 0, was)); return () => set(c, was); },
});

const slider = (gear: Gear, about: string, example: string, get: (c: VerbContext) => number, set: (c: VerbContext, v: number) => void, shared = false): Verb => ({
  gear, about, example, shared, get: (c) => percent(get(c)),
  run: (c) => { const was = get(c); set(c, position(c, 0, was)); return () => set(c, was); },
});

const knob = (which: Knob, about: string, example: string): Verb =>
  slider(which, about, example, (c) => c.desk.engine.decks[c.deck].knobs[which], (c, v) => c.desk.engine.setKnob(c.deck, which, v));

const press = (gear: Gear, about: string, example: string, act: (c: VerbContext) => void, get?: (c: VerbContext) => Value): Verb =>
  ({ gear, about, example, run: (c) => { act(c); return undefined; }, ...(get ? { get } : {}) });

const reader = (about: string, example: string, get: (c: VerbContext) => Value, shared = false): Verb => ({ gear: null, about, example, shared, get });

const variable = (c: VerbContext): string => {
  const a = arg(c, 0);
  return a?.kind === 'text' || a?.kind === 'word' ? a.value : fail(c, `"${c.call.verb}" needs a name in quotes.`);
};
const deckOf = (c: VerbContext) => c.desk.engine.decks[c.deck];

export const VERBS: Record<string, Verb> = {
  play: press('play', 'Start the deck.', 'play', (c) => c.desk.engine.play(c.deck, c.desk.engine.lag()), (c) => deckOf(c).playing),
  pause: press('play', 'Pause the deck.', 'pause', (c) => c.desk.engine.pause(c.deck), (c) => !deckOf(c).playing),
  play_pause: press('play', 'Start or pause the deck.', 'play_pause', (c) => c.desk.engine.playPause(c.deck), (c) => deckOf(c).playing),
  stop: press('stop', 'Stop and go back to the cue point.', 'stop', (c) => c.desk.engine.stop(c.deck), (c) => !deckOf(c).playing),
  cue: {
    gear: 'cue', holds: true, about: 'The Cue button: back to the cue point, set it, or play while held.', example: 'cue',
    run: (c) => { c.desk.engine.cueDown(c.deck); return () => c.desk.engine.cueUp(c.deck); }, get: (c) => deckOf(c).cueHeld,
  },
  set_cue: press('cue', 'Put the cue point here.', 'set_cue', (c) => c.desk.engine.setCue(c.deck)),
  goto_cue: press('cue', 'Jump to the cue point without stopping.', 'goto_cue', (c) => c.desk.engine.seek(c.deck, deckOf(c).cue)),
  sync: { ...toggle('sync', 'Match tempo and beat to the other deck.', 'sync', (c) => deckOf(c).sync, (c, on) => c.desk.engine.setSync(c.deck, on)) },
  play_sync: press('sync', 'Start in time with the other deck.', 'play_sync', (c) => { c.desk.engine.setSync(c.deck, true); c.desk.engine.play(c.deck, c.desk.engine.lag()); }, (c) => deckOf(c).playing && deckOf(c).sync),
  match_bpm: press('sync', 'Match only the tempo.', 'match_bpm', (c) => c.desk.engine.matchBpm(c.deck)),

  loop: {
    gear: 'loop', about: 'Loop this many beats, or leave the loop.', example: 'loop 4',
    run: (c) => {
      const a = arg(c, 0);
      const was = deckOf(c).loop !== null;
      if (a?.kind === 'word' && (a.value === 'on' || a.value === 'off')) { if ((a.value === 'on') !== was) c.desk.engine.loop(c.deck); } else {
        if (a && a.kind !== 'number') fail(c, `"${a.kind === 'query' ? 'that' : a.value}" is not a loop length.`);
        if (a?.kind === 'number' && a.value <= 0) fail(c, 'A loop needs a length above zero.');
        c.desk.engine.loop(c.deck, a?.kind === 'number' ? a.value : undefined);
      }
      return () => c.desk.engine.loopOff(c.deck);
    },
    get: (c) => { const n = optional(c, 0); const loop = deckOf(c).loop; return loop !== null && (n === null || Math.abs(loop.beats - n) < 1e-6); },
  },
  loop_in: press('loop', 'Start a loop by hand.', 'loop_in', (c) => c.desk.engine.loopIn(c.deck)),
  loop_out: press('loop', 'End the loop by hand and repeat it.', 'loop_out', (c) => c.desk.engine.loopOut(c.deck)),
  loop_exit: press('loop', 'Leave the loop.', 'loop_exit', (c) => c.desk.engine.loopOff(c.deck)),
  loop_half: press('loop', 'Halve the loop.', 'loop_half', (c) => c.desk.engine.resizeLoop(c.deck, 0.5)),
  loop_double: press('loop', 'Double the loop.', 'loop_double', (c) => c.desk.engine.resizeLoop(c.deck, 2)),
  loop_roll: {
    gear: 'looproll', holds: true, about: 'Repeat this many beats while held, then carry on where the song would have been.', example: 'loop_roll 0.25',
    run: (c) => { c.desk.engine.rollDown(c.deck, Math.abs(number(c, 0, 'a length in beats').value) || 0.25); return () => c.desk.engine.rollUp(c.deck); },
    get: (c) => { const n = optional(c, 0); const roll = deckOf(c).roll; return roll !== null && (n === null || Math.abs(roll - n) < 1e-6); },
  },
  slicer: {
    gear: 'slicer', holds: true, about: 'Repeat one of the eight beats around the needle while held.', example: 'slicer 1',
    run: (c) => { c.desk.engine.sliceDown(c.deck, slot(c, 0, 'the slice')); return () => c.desk.engine.rollUp(c.deck); },
  },
  saved_loop: press('savedloops', 'Save the loop here, or jump into it.', 'saved_loop 1', (c) => c.desk.engine.savedLoop(c.deck, slot(c, 0, 'the loop')), (c) => deckOf(c).savedLoops[slot(c, 0, 'the loop')] !== null),
  loop_delete: press('savedloops', 'Clear a saved loop.', 'loop_delete 1', (c) => c.desk.engine.deleteSavedLoop(c.deck, slot(c, 0, 'the loop'))),
  beatjump: press('beatjump', 'Jump by beats without losing the groove.', 'beatjump +4', (c) => c.desk.engine.beatjump(c.deck, number(c, 0, 'a number of beats').value)),
  hot_cue: {
    gear: 'hotcue', holds: true, about: 'Set a hot cue, or jump to it.', example: 'hot_cue 1',
    run: (c) => { const n = slot(c, 0, 'the hot cue'); c.desk.engine.hotCueDown(c.deck, n); return () => c.desk.engine.hotCueUp(c.deck, n); },
    get: (c) => deckOf(c).hotCues[slot(c, 0, 'the hot cue')] !== null,
  },
  delete_cue: press('hotcue', 'Clear a hot cue.', 'delete_cue 1', (c) => c.desk.engine.deleteHotCue(c.deck, slot(c, 0, 'the hot cue'))),

  pitch: {
    gear: 'pitch', about: 'Set the tempo: 100% is normal, +0.5% is a step, 126 bpm is a target.', example: 'pitch +0.1%',
    run: (c) => {
      const a = number(c, 0, 'a tempo');
      const deck = deckOf(c);
      const was = deck.pitch;
      let goal: number;
      if (a.unit === 'bpm') {
        const own = c.desk.engine.bpm(c.deck);
        if (own === null) return undefined;
        goal = ((a.value / own) * c.desk.engine.rate(c.deck) - 1) * 100;
      } else goal = a.relative ? was + a.value : a.value - 100;
      const room = PITCH_RANGES.find((r) => r >= Math.abs(goal) - 1e-9) ?? 50;
      if (room > deck.pitchRange) c.desk.engine.setPitchRange(c.deck, room);
      c.desk.engine.setPitch(c.deck, goal);
      return () => c.desk.engine.setPitch(c.deck, was);
    },
    get: (c) => 100 + deckOf(c).pitch,
  },
  pitch_reset: press('pitch', 'Back to the tempo of the song.', 'pitch_reset', (c) => c.desk.engine.setPitch(c.deck, 0)),
  pitch_range: press('range', 'How far the tempo slider reaches: 8, 16 or 50 percent.', 'pitch_range 16', (c) => {
    const n = number(c, 0, 'a range').value;
    if (!(PITCH_RANGES as readonly number[]).includes(n)) fail(c, 'The ranges are 8, 16 and 50.');
    c.desk.engine.setPitchRange(c.deck, n);
  }, (c) => deckOf(c).pitchRange),
  pitch_bend: {
    gear: 'nudge', holds: true, about: 'Push or pull the record while held.', example: 'pitch_bend +3%',
    run: (c) => { c.desk.engine.nudge(c.deck, clamp(number(c, 0, 'a push in percent').value / 3, -3, 3)); return () => c.desk.engine.nudge(c.deck, 0); },
  },
  both_pitch: {
    gear: 'pitch', shared: true, about: 'Move both tempos together.', example: 'both_pitch +0.5%',
    run: (c) => { c.desk.engine.shiftBoth(number(c, 0, 'a step in percent').value); return undefined; },
  },
  key_lock: toggle('keylock', 'Keep the pitch while the tempo changes.', 'key_lock', (c) => deckOf(c).keyLock, (c, on) => c.desk.engine.setKeyLock(c.deck, on)),

  eq_low: knob('low', 'The bass knob.', 'eq_low 0%'),
  eq_mid: knob('mid', 'The mid knob.', 'eq_mid 50%'),
  eq_high: knob('high', 'The high knob.', 'eq_high 50%'),
  gain: knob('gain', 'The gain knob.', 'gain 50%'),
  filter: knob('filter', 'The filter knob: 50% is off.', 'filter 80%'),
  level: slider('volume', 'The channel fader.', 'level 100%', (c) => deckOf(c).volume, (c, v) => c.desk.engine.setVolume(c.deck, v)),
  volume: slider('volume', 'The channel fader.', 'volume 100%', (c) => deckOf(c).volume, (c, v) => c.desk.engine.setVolume(c.deck, v)),
  crossfader: slider('crossfader', 'The crossfader: 0% is left, 100% is right.', 'crossfader 50%', (c) => c.desk.engine.crossfader, (c, v) => c.desk.engine.setCrossfader(v), true),
  auto_crossfade: {
    gear: 'crossfader', shared: true, about: 'Glide the crossfader to a side.', example: 'auto_crossfade 100%',
    run: (c) => { c.desk.engine.glideCrossfader(position(c, 0, c.desk.engine.crossfader)); return undefined; },
  },
  crossfader_cut: { gear: 'vinyl', shared: true, holds: true, about: 'Silence the deck under your hand while held, as if the crossfader were cut.', example: 'crossfader_cut', run: (c) => { c.desk.engine.cutCrossfader(true, c.desk.activeDeck); return () => c.desk.engine.cutCrossfader(false); } },
  crossfader_curve: press('curve', 'Choose the feel of the crossfader.', "crossfader_curve 'scratch'", (c) => c.desk.setCurve(name(c, 0, ['smooth', 'scratch'] as const, 'a curve')), (c) => c.desk.engine.curve),
  master_volume: slider('master', 'The master volume.', 'master_volume 50%', (c) => c.desk.engine.master, (c, v) => c.desk.engine.setMaster(v), true),
  headphone_volume: slider('preview', 'The preview volume.', 'headphone_volume 80%', (c) => c.desk.engine.previewLevel, (c, v) => c.desk.engine.setPreviewLevel(v), true),
  pfl: toggle('pfl', 'Hear the deck in the preview ear.', 'pfl', (c) => deckOf(c).pfl, (c, on) => c.desk.engine.setPfl(c.deck, on)),
  quantize_all: { ...toggle('quantize', 'Snap cues and loops to the beat.', 'quantize_all', (c) => c.desk.engine.quantize, (c, on) => c.desk.engine.setQuantize(on)), shared: true },

  effect_active: {
    gear: 'effect', about: 'Switch an effect on or off.', example: "effect_active 'echo' on",
    run: (c) => {
      const deck = deckOf(c);
      // A layout with several slots counts them. Here every deck has one, so 1 may be said and nothing else.
      const at = arg(c, 0)?.kind === 'number' && c.args.length > 1 ? 1 : 0;
      if (at === 1 && number(c, 0, 'the slot').value !== 1) fail(c, 'Each deck has one effect slot here, number 1.');
      const first = arg(c, at);
      const named = first?.kind === 'text' || (first?.kind === 'word' && !['on', 'off', 'toggle'].includes(first.value));
      const effect: EffectName = named ? name(c, at, EFFECTS, 'an effect') : deck.effect.name;
      const was = { ...deck.effect };
      c.desk.engine.setEffect(c.deck, { name: effect, on: flag(c, at + (named ? 1 : 0), was.on && was.name === effect) });
      return () => c.desk.engine.setEffect(c.deck, { on: was.on, name: was.name });
    },
    get: (c) => { const e = deckOf(c).effect; const a = arg(c, arg(c, 0)?.kind === 'number' ? 1 : 0); return e.on && (a?.kind !== 'text' || a.value.toLowerCase() === e.name); },
  },
  effect_select: press('effect', 'Choose the effect without switching it on.', "effect_select 'reverb'", (c) => c.desk.engine.setEffect(c.deck, { name: name(c, 0, EFFECTS, 'an effect') }), (c) => deckOf(c).effect.name),
  effect_slider: {
    gear: 'effect', about: 'Move an effect knob: 1 is amount, 2 is length.', example: 'effect_slider 1 70%',
    run: (c) => {
      const named = arg(c, 0)?.kind === 'text' ? 1 : 0;
      const which = number(c, named, 'the knob, 1 or 2').value;
      if (which !== 1 && which !== 2) fail(c, 'Every effect has two knobs, 1 and 2.');
      const field = which === 1 ? 'amount' : 'length';
      const was = deckOf(c).effect[field];
      c.desk.engine.setEffect(c.deck, { [field]: position(c, named + 1, was) });
      return () => c.desk.engine.setEffect(c.deck, { [field]: was });
    },
  },
  backspin: press('backspin', 'Throw the record back and stop.', 'backspin', (c) => c.desk.engine.backspin(c.deck)),
  brake: press('brake', 'Slow the record to a stop.', 'brake', (c) => c.desk.engine.brake(c.deck)),
  echo_out: press('echoout', 'Stop the song and let its echo ring.', 'echo_out', (c) => c.desk.engine.echoOut(c.deck)),

  mute_stem: {
    gear: 'stems', about: 'Take a part out of the song, or bring it back.', example: "mute_stem 'vocal'",
    run: (c) => {
      const { engine } = c.desk;
      const part = name(c, 0, PARTS, 'a stem');
      const back = keepParts(c);
      engine.setPart(c.deck, part, !flag(c, 1, !engine.partOn(c.deck, part)));
      return back;
    },
    get: (c) => !c.desk.engine.partOn(c.deck, name(c, 0, PARTS, 'a stem')),
  },
  only_stem: {
    gear: 'stems', about: 'Keep one part of the song, or bring everything back.', example: "only_stem 'vocal'",
    run: (c) => {
      const back = keepParts(c);
      c.desk.engine.onlyStem(c.deck, name(c, 0, PARTS, 'a stem'));
      return back;
    },
    get: (c) => c.desk.engine.hears(c.deck, [name(c, 0, PARTS, 'a stem')]),
  },
  all_stems: press('stems', 'Bring every part back.', 'all_stems', (c) => { for (const s of STEMS) c.desk.engine.setStem(c.deck, s, true); }, (c) => c.desk.engine.hears(c.deck, STEMS)),
  sampler_play: { gear: 'sampler', shared: true, about: 'Play a sound of the sampler.', example: 'sampler_play 4', run: (c) => { c.desk.engine.playSample(slot(c, 0, 'the sound')); return undefined; } },
  sampler_stop: { gear: 'sampler', shared: true, about: 'Stop a sound of the sampler.', example: 'sampler_stop 4', run: (c) => { c.desk.engine.backend.stopSample(slot(c, 0, 'the sound')); return undefined; } },
  slip_mode: toggle('slip', 'Keep the song moving underneath loops and scratches.', 'slip_mode', (c) => deckOf(c).slip, (c, on) => c.desk.engine.setSlip(c.deck, on)),
  vinyl_mode: toggle('vinyl', 'Let the middle of the jog wheel scratch.', 'vinyl_mode', (c) => deckOf(c).vinyl, (c, on) => c.desk.engine.setVinyl(c.deck, on)),

  pad: {
    gear: 'hotcue', holds: true, about: 'Press a pad of the page that is showing.', example: 'pad 1',
    run: (c) => { const n = slot(c, 0, 'the pad'); c.desk.padDown(c.deck, n); return () => c.desk.padUp(c.deck, n); },
  },
  padshift: press('hotcue', 'Clear what a pad holds.', 'padshift 1', (c) => c.desk.padClear(c.deck, slot(c, 0, 'the pad'))),
  pad_page: press('hotcues', 'Show the next pad page, or one by name.', "pad_page 'sampler'", (c) => {
    const a = arg(c, 0);
    if (!a || a.kind === 'number') { c.desk.nextPadPage(c.deck, a?.kind === 'number' && a.value < 0 ? -1 : 1); return; }
    const wanted = (a.kind === 'query' ? '' : a.value).toLowerCase().replace(/[\s+]/g, '');
    const page = PAD_PAGES.find((p) => p.id === wanted || p.name.toLowerCase().replace(/[\s+]/g, '') === wanted);
    if (!page) fail(c, `There is no pad page called "${wanted}". Choose ${PAD_PAGES.map((p) => p.name).join(', ')}.`);
    c.desk.setPadPage(c.deck, page!.id as PadPage);
  }, (c) => c.desk.padPage[c.deck]),

  load: press('load', 'Load the selected song.', 'load', (c) => { void c.desk.loadSelected(c.deck); }),
  browser_scroll: { gear: 'tracks', shared: true, about: 'Move through the track list.', example: 'browser_scroll +1', run: (c) => { c.desk.scrollBrowser(number(c, 0, 'a number of rows').value); return undefined; } },
  record: { gear: 'record', shared: true, about: 'Start or stop recording.', example: 'record', run: (c) => { const on = flag(c, 0, c.desk.recording); if (on !== c.desk.recording) c.desk.toggleRecording(); return undefined; }, get: (c) => c.desk.recording },
  sandbox: { gear: 'sandbox', shared: true, about: 'Try the next mix in the preview ear only.', example: 'sandbox', run: (c) => { c.desk.toggleSandbox(); return undefined; }, get: (c) => c.desk.engine.sandbox !== null },
  mic: { gear: 'mic', shared: true, about: 'Open or close the microphone.', example: 'mic', run: (c) => { c.desk.toggleMicrophone(); return undefined; }, get: (c) => c.desk.microphone },

  set: {
    gear: null, shared: true, about: 'Remember a number or a word.', example: "set 'size' 4",
    run: (c) => {
      const key = variable(c);
      const a = arg(c, 1);
      const now = c.vars.get(key);
      if (!a || a.kind === 'query') return fail(c, `"set" needs a value after the name.`);
      c.vars.set(key, a.kind === 'number' ? (a.relative ? (typeof now === 'number' ? now : 0) + a.value : a.value) : a.value);
      return undefined;
    },
  },
  toggle: { gear: null, shared: true, about: 'Switch a remembered value between 0 and 1.', example: "toggle 'mode'", run: (c) => { const key = variable(c); c.vars.set(key, c.vars.get(key) ? 0 : 1); return undefined; } },
  get_var: reader('Read a remembered value.', "get_var 'size'", (c) => c.vars.get(variable(c)) ?? 0, true),
  var: reader('True when a remembered value is not zero.', "var 'mode' ? sync : play", (c) => c.vars.get(variable(c)) ?? 0, true),
  get_bpm: reader('The tempo you hear.', 'get_bpm > 120 ? loop 4 : loop 8', (c) => Math.round((c.desk.engine.bpm(c.deck) ?? 0) * 100) / 100),
  get_beat: reader('The beat of the bar, 1 to 4.', 'get_beat = 1 ? play : nothing', (c) => { const b = c.desk.engine.beat(c.deck); const g = c.desk.engine.grid(c.deck); return b === null || !g ? 0 : (((Math.floor(b) % g.beatsPerBar) + g.beatsPerBar) % g.beatsPerBar) + 1; }),
  loaded: reader('True when a song is on the deck.', 'loaded ? play : load', (c) => deckOf(c).track !== null),
  is_audible: reader('True when the room hears the deck.', 'is_audible ? nothing : load', (c) => deckOf(c).playing && c.desk.engine.level(c.deck) > 0.06),
  other_playing: reader('True when the other deck plays.', 'other_playing ? play_sync : play', (c) => c.desk.engine.decks[other(c.deck)].playing),
  wait: { gear: null, shared: true, about: 'Wait before the next command, in beats or milliseconds.', example: 'loop 4 & wait 4bt & loop_exit', run: () => undefined },
  nothing: { gear: null, shared: true, about: 'Do nothing. Useful after ":".', example: 'play ? nothing : play', run: () => undefined, get: () => false },
};

/** Checked against the public list of the real command language in December 2026. */
export const ONLY_HERE = ['both_pitch', 'crossfader_cut', 'brake', 'echo_out', 'all_stems', 'other_playing'] as const;
for (const verb of ONLY_HERE) VERBS[verb]!.own = true;

const ALIASES: Record<string, string> = {
  quantize: 'quantize_all', delete_saved_loop: 'loop_delete', hotcue: 'hot_cue', master_tempo: 'key_lock', echoout: 'echo_out', loop_length: 'loop', effect: 'effect_active', playpause: 'play_pause',
  headphones: 'pfl', scratch_mode: 'vinyl_mode', load_selected: 'load',
};

const distance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let k = 1; k <= b.length; k++) next[k] = Math.min(next[k - 1]! + 1, row[k]! + 1, row[k - 1]! + (a[i - 1] === b[k - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
};

/** The verb of a call, or a sentence that says what the player may have meant. */
export function verbOf(call: Call): Verb {
  const known = VERBS[ALIASES[call.verb] ?? call.verb];
  if (known) { if (!VERBS[call.verb]) call.verb = ALIASES[call.verb]!; return known; }
  const close = Object.keys(VERBS).map((v) => ({ v, d: distance(call.verb, v) - (v.startsWith(call.verb) || call.verb.startsWith(v) ? 2 : 0) })).sort((a, b) => a.d - b.d)[0]!;
  throw new ScriptError(close.d <= 3 ? `"${call.verb}" is not a command. Did you mean "${close.v}"? Example: ${VERBS[close.v]!.example}` : `"${call.verb}" is not a command. Open the command list to see them all.`);
}
