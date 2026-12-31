import type { Desk } from '@/desk/desk';
import { GEAR, GEAR_NAMES, type Gear } from '@/desk/gear';
import { other, type DeckId } from '@/shared/types';
import { callsOf, parse, ScriptError, type Arg, type Call, type Script, type Step } from './parser';
import { VERBS, verbOf, type Undo, type Value, type VerbContext } from './verbs';

export interface Held { release(): void }
interface Task { queue: Step[]; deck: DeckId; undos: NonNullable<Undo>[]; released: boolean; ready: () => boolean }

const truth = (v: Value): boolean => (typeof v === 'string' ? v !== '' && v !== '0' && v !== '0%' : Boolean(v));
const asNumber = (v: Value): number => (typeof v === 'string' ? Number.parseFloat(v) : Number(v));

/** Runs commands for pads, keys and the command box, on the same clock as the music. */
export class Scripts {
  readonly vars = new Map<string, Value>();
  private waiting: Task[] = [];

  constructor(private readonly desk: Desk) {}

  /** Null when a command is fine, otherwise a sentence about what is wrong with it. */
  static check(source: string): string | null {
    try {
      const script = parse(source);
      for (const call of callsOf(script)) {
        const verb = verbOf(call);
        if (call.verb === 'wait' && call.args[0]?.kind !== 'number') return 'Say how long to wait, for example: wait 4bt or wait 500ms';
        if (!verb.run && call.compare === null && !conditionIn(script, call)) return `"${call.verb}" only reads something. Use it before a "?". Example: ${verb.example}`;
        for (const arg of call.args) if (arg.kind === 'word' && !['on', 'off', 'toggle'].includes(arg.value) && call.verb !== 'set') verbArgument(call, arg);
      }
      return null;
    } catch (error) {
      if (error instanceof ScriptError) return error.message;
      throw error;
    }
  }

  /** The first control in a command that the player does not have yet. */
  locked(script: Script): Gear | null {
    for (const call of callsOf(script)) {
      const gear = verbOf(call).gear;
      if (gear && !this.desk.can(gear)) return gear;
    }
    return null;
  }

  /**
   * Run a command on press. Releasing the returned handle lets go of everything that is held.
   * With `polite`, controls that are not on the player's desk yet stay untouched.
   */
  run(source: string, options: { deck?: DeckId; polite?: boolean } = {}): Held {
    const nothing: Held = { release: () => undefined };
    let script: Script;
    try {
      script = parse(source);
      for (const call of callsOf(script)) verbOf(call);
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      this.desk.tell(error.message, 'warn');
      return nothing;
    }
    if (options.polite) {
      const gear = this.locked(script);
      if (gear) {
        this.desk.tell(this.desk.hidden.has(gear) ? `${GEAR_NAMES[gear]} is put away for this drill.` : `${GEAR_NAMES[gear]} joins your desk in level ${GEAR[gear]}.`, 'info');
        return nothing;
      }
    }
    const task: Task = { queue: script, deck: options.deck ?? this.desk.activeDeck, undos: [], released: false, ready: () => true };
    this.step(task);
    return {
      release: () => {
        if (task.released) return;
        task.released = true;
        for (const undo of task.undos.splice(0).reverse()) undo();
      },
    };
  }

  /** Commands after a `wait`. */
  tick(): void {
    if (this.waiting.length === 0) return;
    const due = this.waiting.filter((t) => t.ready());
    if (due.length === 0) return;
    this.waiting = this.waiting.filter((t) => !due.includes(t));
    for (const task of due) this.step(task);
  }

  stopAll(): void { this.waiting = []; }

  private step(task: Task): void {
    try {
      while (task.queue.length > 0) {
        const [next, ...rest] = task.queue as [Step, ...Step[]];
        task.queue = rest;
        if (next.type === 'if') { task.queue = [...(this.test(next.test, task.deck) ? next.yes : next.no), ...rest]; continue; }
        const verb = verbOf(next.call);
        if (next.call.verb === 'wait') { this.wait(task, next.call); return; }
        if (!verb.run) throw new ScriptError(`"${next.call.verb}" only reads something. Use it before a "?". Example: ${verb.example}`);
        const undo = verb.run(this.context(next.call, task.deck));
        if (undo && (verb.holds || next.call.hold)) { if (task.released) undo(); else task.undos.push(undo); }
      }
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      this.desk.tell(error.message, 'warn');
    }
  }

  private wait(task: Task, call: Call): void {
    const a = call.args[0];
    if (a?.kind !== 'number') throw new ScriptError('Say how long to wait, for example: wait 4bt or wait 500ms');
    const engine = this.desk.engine;
    const deck = this.deck(call, task.deck);
    const now = engine.now();
    const beats = a.unit !== 'ms';
    const beat = engine.beat(deck);
    if (beats && beat !== null && engine.decks[deck].playing && engine.decks[deck].loop === null) {
      const goal = beat + a.value;
      const latest = now + (a.value * 60) / (engine.bpm(deck) ?? 120) + 2;
      task.ready = () => (engine.beat(deck) ?? Infinity) >= goal || engine.now() >= latest;
    } else {
      const until = now + (beats ? (a.value * 60) / (engine.bpm(deck) ?? 120) : a.value / 1000);
      task.ready = () => engine.now() >= until;
    }
    this.waiting.push(task);
  }

  private deck(call: Call, fallback: DeckId): DeckId {
    if (call.deck === 1 || call.deck === 2) return (call.deck - 1) as DeckId;
    if (call.deck === 'active') return this.desk.activeDeck;
    return call.deck === 'other' ? other(fallback) : fallback;
  }

  private context(call: Call, fallback: DeckId): VerbContext {
    const deck = this.deck(call, fallback);
    const resolve = (arg: Arg): Arg => {
      if (arg.kind !== 'query') return arg;
      const v = this.read(arg.call, deck);
      const n = asNumber(v);
      return Number.isFinite(n) ? { kind: 'number', value: n, relative: false, unit: typeof v === 'string' && v.endsWith('%') ? '%' : '' } : { kind: 'text', value: String(v) };
    };
    return { desk: this.desk, deck, args: call.args, call, vars: this.vars, resolve };
  }

  read(call: Call, deck: DeckId): Value {
    const verb = verbOf(call);
    if (!verb.get) throw new ScriptError(`"${call.verb}" cannot be asked about. It only acts. Example: ${verb.example}`);
    return verb.get(this.context(call, deck));
  }

  private test(call: Call, deck: DeckId): boolean {
    const value = this.read(call, deck);
    if (!call.compare) return truth(value);
    const to = this.context(call, deck).resolve(call.compare.to);
    const { op } = call.compare;
    if (to.kind !== 'number') {
      const same = to.kind !== 'query' && String(value).toLowerCase() === to.value.toLowerCase();
      return op === '!=' ? !same : same;
    }
    const n = asNumber(value);
    return { '=': Math.abs(n - to.value) < 1e-6, '!=': Math.abs(n - to.value) >= 1e-6, '>': n > to.value, '<': n < to.value, '>=': n >= to.value, '<=': n <= to.value }[op];
  }

  /** Whether a pad with this command should be lit: the state of its first command that has one. */
  lit(source: string, deck: DeckId): boolean {
    try {
      for (const call of callsOf(parse(source))) {
        const verb = verbOf(call);
        if (!verb.get || !verb.run || call.verb === 'nothing') continue;
        const v = verb.get(this.context(call, deck));
        return typeof v === 'boolean' ? v : false;
      }
    } catch (error) { if (!(error instanceof ScriptError)) throw error; }
    return false;
  }
}

const conditionIn = (script: Script, call: Call): boolean => script.some((s) => (s.type === 'if' ? s.test === call || conditionIn(s.yes, call) || conditionIn(s.no, call) : s.call.args.some((a) => a.kind === 'query' && a.call === call)));

/** Bare words are allowed where a name is expected, so that effect_active echo works too. */
function verbArgument(call: Call, arg: { value: string }): void {
  const takesNames = ['effect_active', 'effect_select', 'mute_stem', 'only_stem', 'pad_page', 'crossfader_curve', 'get_var', 'var', 'toggle'];
  if (!takesNames.includes(call.verb)) throw new ScriptError(`"${call.verb}" does not know what to do with "${arg.value}". Example: ${VERBS[call.verb]!.example}`);
}

/** Commands that make small steps repeat while the key is held down. */
export const repeats = (source: string): boolean => {
  try {
    return [...callsOf(parse(source))].every((c) => ['pitch', 'both_pitch', 'browser_scroll'].includes(c.verb) || (c.args[0]?.kind === 'number' && c.args[0].relative && c.args[0].unit === '%' && c.verb !== 'pitch_bend'));
  } catch { return false; }
};
