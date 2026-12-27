/** A plan for a night: which songs open it, lift it, carry the peak and bring everybody home. */
export const PARTS = ['opening', 'rise', 'peak', 'close'] as const;
export type Part = (typeof PARTS)[number];
export type Plan = Record<Part, string[]>;

export const PART_NAMES: Record<Part, { name: string; about: string }> = {
  opening: { name: 'Opening', about: 'Room to arrive' }, rise: { name: 'Rise', about: 'A little more each time' },
  peak: { name: 'Peak', about: 'What they will talk about' }, close: { name: 'Close', about: 'Bring them home' },
};

export const EMPTY_PLAN: Plan = { opening: [], rise: [], peak: [], close: [] };

/** Every song of the plan in the order it will be played. */
export const orderOf = (plan: Plan): string[] => PARTS.flatMap((part) => plan[part]);

export const without = (plan: Plan, id: string): Plan => Object.fromEntries(PARTS.map((part) => [part, plan[part].filter((x) => x !== id)])) as Plan;

/** A song has one place in a night. Adding it again moves it. */
export function addTo(plan: Plan, part: Part, id: string): Plan { const rest = without(plan, id); return { ...rest, [part]: [...rest[part], id] }; }

/** One place earlier or later, across the borders between the parts. */
export function moved(plan: Plan, id: string, by: 1 | -1): Plan {
  const at = PARTS.findIndex((part) => plan[part].includes(id));
  if (at < 0) return plan;
  const list = [...plan[PARTS[at]!]];
  const from = list.indexOf(id);
  const to = from + by;
  if (to >= 0 && to < list.length) { list.splice(from, 1); list.splice(to, 0, id); return { ...plan, [PARTS[at]!]: list }; }
  const next = PARTS[at + by];
  if (!next) return plan;
  const rest = without(plan, id);
  return { ...rest, [next]: by === 1 ? [id, ...rest[next]] : [...rest[next], id] };
}
