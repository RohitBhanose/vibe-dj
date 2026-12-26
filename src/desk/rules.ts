import type { Track } from '@/shared/types';

/** Rules for filter folders, such as: bpm 118-122 and genre bollywood and energy >= 3 */
export type Condition =
  | { field: 'bpm' | 'energy' | 'minutes'; low: number; high: number }
  | { field: 'genre' | 'artist' | 'title' | 'tag' | 'key'; text: string }
  | { field: 'grid'; checked: boolean };
export interface Rule { any: Condition[][] }

const NUMBERS = ['bpm', 'energy', 'minutes'] as const;
const TEXTS = ['genre', 'artist', 'title', 'tag', 'key'] as const;

export function parseRule(text: string): Rule | { error: string } {
  if (!text.trim()) return { error: 'Write a rule, for example: bpm 118-122 and genre bollywood' };
  const any: Condition[][] = [];
  for (const group of text.toLowerCase().split(/\s+or\s+/)) {
    const all: Condition[] = [];
    for (const part of group.split(/\s+and\s+/)) {
      const [field = '', ...rest] = part.trim().split(/\s+/);
      const value = rest.join(' ');
      if ((NUMBERS as readonly string[]).includes(field)) {
        const range = /^(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)$/.exec(value);
        const limit = /^(>=|<=|>|<|=)?\s*(\d+(?:\.\d+)?)$/.exec(value);
        const f = field as (typeof NUMBERS)[number];
        if (range) all.push({ field: f, low: Math.min(Number(range[1]), Number(range[2])), high: Math.max(Number(range[1]), Number(range[2])) });
        else if (limit) {
          const n = Number(limit[2]);
          const near = f === 'bpm' ? 0.5 : 0;
          const [low, high] = { '>=': [n, Infinity], '<=': [0, n], '>': [n + 1e-9, Infinity], '<': [0, n - 1e-9], '=': [n - near, n + near] }[limit[1] ?? '='] as [number, number];
          all.push({ field: f, low, high });
        } else return { error: `"${part.trim()}" needs a number, for example: ${field} ${field === 'bpm' ? '118-122' : '>= 3'}` };
      } else if ((TEXTS as readonly string[]).includes(field)) {
        if (!value) return { error: `"${field}" needs a word after it, for example: ${field} ${field === 'key' ? '8a' : 'house'}` };
        all.push({ field: field as (typeof TEXTS)[number], text: value });
      } else if (field === 'grid') all.push({ field: 'grid', checked: value !== 'unchecked' });
      else return { error: `"${field}" is not something a rule knows. Use bpm, energy, minutes, genre, artist, title, tag, key or grid.` };
    }
    any.push(all);
  }
  return { any };
}

const holds = (c: Condition, t: Track): boolean => {
  switch (c.field) {
    case 'bpm': { const bpm = t.analysis?.grid.bpm; return bpm !== undefined && bpm >= c.low && bpm <= c.high; }
    case 'energy': return t.energy !== null && t.energy >= c.low && t.energy <= c.high;
    case 'minutes': return t.duration / 60 >= c.low && t.duration / 60 <= c.high;
    case 'tag': return t.tags.some((x) => x.toLowerCase() === c.text);
    case 'key': return t.analysis?.key.toLowerCase() === c.text;
    case 'grid': return t.gridChecked === c.checked;
    default: return t[c.field].toLowerCase().includes(c.text);
  }
};

export const matches = (rule: Rule, track: Track): boolean => rule.any.some((all) => all.every((c) => holds(c, track)));
