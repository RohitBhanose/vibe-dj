/** A subset of VDJscript, the command language of the big DJ programs. Text in, a small tree out. */

export type DeckRef = 1 | 2 | 'active' | 'other';
export type Unit = '' | '%' | 'bt' | 'ms' | 'bpm';
export type Arg =
  | { kind: 'number'; value: number; relative: boolean; unit: Unit }
  | { kind: 'text'; value: string }
  | { kind: 'word'; value: string }
  | { kind: 'query'; call: Call };
export type Comparison = '=' | '!=' | '>' | '<' | '>=' | '<=';
export interface Call { deck: DeckRef | null; verb: string; args: Arg[]; hold: boolean; compare: { op: Comparison; to: Arg } | null }
export type Step = { type: 'call'; call: Call } | { type: 'if'; test: Call; yes: Step[]; no: Step[] };
export type Script = Step[];

/** The message is a sentence for the person who wrote the command. */
export class ScriptError extends Error {}

interface Token { kind: 'word' | 'text' | 'number' | 'sign'; text: string }

const NUMBER = /^([+-]?)(\d+(?:\.\d+)?|\.\d+)(?:\/(\d+))?(%|bt|ms|bpm)?$/i;

function tokens(source: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (c === '\'' || c === '"') {
      const end = source.indexOf(c, i + 1);
      if (end < 0) throw new ScriptError(`There is a ${c} without a partner. Close the name, for example 'echo'.`);
      out.push({ kind: 'text', text: source.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    const sign = /^(>=|<=|==|!=|[&?:()=<>])/.exec(source.slice(i));
    if (sign) { out.push({ kind: 'sign', text: sign[1] === '==' ? '=' : sign[1]! }); i += sign[1]!.length; continue; }
    const word = /^[^\s&?:()=<>'"!]+/.exec(source.slice(i));
    if (!word) throw new ScriptError(`"${c}" does not belong in a command.`);
    out.push({ kind: NUMBER.test(word[0]) ? 'number' : 'word', text: word[0] });
    i += word[0].length;
  }
  return out;
}

const COMPARISONS = new Set(['=', '!=', '>', '<', '>=', '<=']);

class Parser {
  private at = 0;
  constructor(private readonly list: Token[]) {}

  private peek(): Token | undefined { return this.list[this.at]; }
  private sign(text: string): boolean {
    const t = this.peek();
    if (t?.kind !== 'sign' || t.text !== text) return false;
    this.at++;
    return true;
  }

  script(): Script {
    const steps = this.steps();
    const left = this.peek();
    if (left) throw new ScriptError(left.text === ')' ? 'There is a ")" too many.' : `Something is missing before "${left.text}". Join two commands with "&".`);
    return steps;
  }

  private steps(): Step[] {
    const steps: Step[] = [];
    for (;;) {
      if (this.sign('(')) {
        const inner = this.steps();
        if (!this.sign(')')) throw new ScriptError('A "(" is never closed. Add a ")".');
        steps.push(...inner);
      } else {
        const call = this.call();
        if (this.sign('?')) {
          const yes = this.steps();
          const no = this.sign(':') ? this.steps() : [];
          steps.push({ type: 'if', test: call, yes, no });
        } else if (call.compare) throw new ScriptError('A comparison needs a "?" after it, for example: get_bpm > 120 ? sync : play');
        else steps.push({ type: 'call', call });
      }
      if (!this.sign('&')) return steps;
    }
  }

  private call(): Call {
    let deck: DeckRef | null = null;
    if (this.peek()?.kind === 'word' && this.peek()!.text.toLowerCase() === 'deck') {
      this.at++;
      const which = this.peek();
      const name = which?.text.toLowerCase() ?? '';
      const found: DeckRef | undefined = { 1: 1 as const, left: 1 as const, 2: 2 as const, right: 2 as const, active: 'active' as const, other: 'other' as const }[name];
      if (!which || !found) throw new ScriptError('After "deck" comes 1 or 2, for example: deck 1 play');
      this.at++;
      deck = found;
    }
    const t = this.peek();
    if (!t) throw new ScriptError(deck ? `Say what deck ${deck} should do, for example: deck ${deck} play` : 'Write a command first, for example: play');
    if (t.kind !== 'word') throw new ScriptError(`A command starts with a word, not with "${t.text}". For example: loop 4`);
    this.at++;
    if (t.text.toLowerCase() === 'while_pressed') throw new ScriptError('"while_pressed" goes after a command, for example: effect_active \'echo\' on while_pressed');
    const call: Call = { deck, verb: t.text.toLowerCase(), args: [], hold: false, compare: null };
    for (let a = this.peek(); a && a.kind !== 'sign'; a = this.peek()) {
      if (a.kind === 'word' && a.text.toLowerCase() === 'while_pressed') { this.at++; call.hold = true; continue; }
      if (a.kind === 'word' && /^(get_|var$)/i.test(a.text)) { call.args.push({ kind: 'query', call: this.call() }); continue; }
      this.at++;
      call.args.push(this.value(a));
    }
    const op = this.peek();
    if (op?.kind === 'sign' && COMPARISONS.has(op.text)) {
      this.at++;
      const to = this.peek();
      if (!to || to.kind === 'sign') throw new ScriptError(`Something has to follow "${op.text}", for example: get_bpm ${op.text} 120`);
      this.at++;
      call.compare = { op: op.text as Comparison, to: this.value(to) };
    }
    return call;
  }

  private value(t: Token): Arg {
    if (t.kind === 'text') return { kind: 'text', value: t.text };
    const m = t.kind === 'number' ? NUMBER.exec(t.text) : null;
    if (!m) return { kind: 'word', value: t.text.toLowerCase() };
    if (m[3] && Number(m[3]) === 0) throw new ScriptError(`${t.text} divides by zero.`);
    let unit = (m[4]?.toLowerCase() ?? '') as Unit;
    const next = this.peek();
    if (!unit && next?.kind === 'word' && next.text.toLowerCase() === 'bpm') { this.at++; unit = 'bpm'; }
    const size = Number(m[2]) / Number(m[3] ?? 1);
    return { kind: 'number', value: m[1] === '-' ? -size : size, relative: m[1] !== '', unit };
  }
}

export function parse(source: string): Script {
  const list = tokens(source);
  if (list.length === 0) throw new ScriptError('Write a command first, for example: loop 4');
  return new Parser(list).script();
}

export function* callsOf(script: Script): Generator<Call> {
  for (const step of script) {
    const own = step.type === 'call' ? step.call : step.test;
    yield own;
    for (const arg of own.args) if (arg.kind === 'query') yield arg.call;
    if (step.type === 'if') { yield* callsOf(step.yes); yield* callsOf(step.no); }
  }
}
