/** The default keyboard of the big DJ programs, by position on the keyboard, so it works in every layout. */
export const DEFAULT_KEYS: Record<string, string> = {
  'Alt+Digit1': 'deck 1 play_pause', 'Alt+Digit7': 'deck 2 play_pause',
  'Alt+Digit2': 'deck 1 cue', 'Alt+Digit8': 'deck 2 cue',
  'Alt+Digit3': 'deck 1 stop', 'Alt+Digit9': 'deck 2 stop',
  'Alt+Digit4': 'deck 1 loop', 'Alt+Digit0': 'deck 2 loop',
  'Alt+Digit5': 'deck 1 loop_half', 'Alt+Digit6': 'deck 1 loop_double', 'Alt+Minus': 'deck 2 loop_half', 'Alt+Equal': 'deck 2 loop_double',
  'Alt+KeyQ': 'deck 1 sync', 'Alt+KeyU': 'deck 2 sync',
  'Alt+KeyW': 'deck 1 pitch_bend -3%', 'Alt+KeyE': 'deck 1 pitch_bend +3%', 'Alt+KeyI': 'deck 2 pitch_bend -3%', 'Alt+KeyO': 'deck 2 pitch_bend +3%',
  'Alt+KeyR': 'deck 1 pitch -0.1%', 'Alt+KeyT': 'deck 1 pitch +0.1%', 'Alt+KeyP': 'deck 2 pitch -0.1%', 'Alt+BracketLeft': 'deck 2 pitch +0.1%',
  'Alt+KeyY': 'deck 1 pitch_reset', 'Alt+BracketRight': 'deck 2 pitch_reset',
  'Alt+KeyA': 'deck 1 pad 1', 'Alt+KeyS': 'deck 1 pad 2', 'Alt+KeyD': 'deck 1 pad 3', 'Alt+KeyF': 'deck 1 pad 4',
  'Alt+KeyJ': 'deck 2 pad 1', 'Alt+KeyK': 'deck 2 pad 2', 'Alt+KeyL': 'deck 2 pad 3', 'Alt+Semicolon': 'deck 2 pad 4',
  'Alt+KeyZ': 'deck 1 pad 5', 'Alt+KeyX': 'deck 1 pad 6', 'Alt+KeyC': 'deck 1 pad 7', 'Alt+KeyV': 'deck 1 pad 8',
  'Alt+KeyM': 'deck 2 pad 5', 'Alt+Comma': 'deck 2 pad 6', 'Alt+Period': 'deck 2 pad 7', 'Alt+Slash': 'deck 2 pad 8',
  'Alt+KeyG': 'deck 1 pad_page +1', 'Alt+Quote': 'deck 2 pad_page +1',
  'Ctrl+ArrowLeft': 'deck 1 load', 'Ctrl+ArrowRight': 'deck 2 load',
  'Alt+ArrowLeft': 'auto_crossfade 0%', 'Alt+ArrowRight': 'auto_crossfade 100%',
  'Alt+ArrowUp': 'both_pitch +0.5%', 'Alt+ArrowDown': 'both_pitch -0.5%',
  KeyN: 'crossfader_cut',
};

const PAD_KEYS = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'KeyM', 'Comma', 'Period', 'Slash'];
PAD_KEYS.forEach((code, i) => { DEFAULT_KEYS[`Shift+Alt+${code}`] = `deck ${i < 8 ? 1 : 2} padshift ${(i % 8) + 1}`; });

/** What the keys do, in words. The part after the deck, for both decks, and then what belongs to the whole desk. */
export const DECK_ACTIONS: [string, string][] = [
  ['Play or pause', 'play_pause'], ['Cue', 'cue'], ['Stop', 'stop'], ['Sync', 'sync'], ['Load the selected song', 'load'],
  ['Loop', 'loop'], ['Halve the loop', 'loop_half'], ['Double the loop', 'loop_double'],
  ['Nudge back', 'pitch_bend -3%'], ['Nudge forward', 'pitch_bend +3%'], ['Tempo down', 'pitch -0.1%'], ['Tempo up', 'pitch +0.1%'], ['Reset the tempo', 'pitch_reset'],
  ...Array.from({ length: 8 }, (_, i): [string, string] => [`Pad ${i + 1}`, `pad ${i + 1}`]), ['Next pad page', 'pad_page +1'],
];
export const SHARED_ACTIONS: [string, string][] = [
  ['Glide the crossfader left', 'auto_crossfade 0%'], ['Glide the crossfader right', 'auto_crossfade 100%'],
  ['Both tempos up', 'both_pitch +0.5%'], ['Both tempos down', 'both_pitch -0.5%'], ['Cut the crossfader while held', 'crossfader_cut'],
];

/** "deck 2 sync" in words: "Sync, deck 2". A command of the player's own is shown as they wrote it. */
export function actionName(script: string): string {
  const shared = SHARED_ACTIONS.find(([, s]) => s === script);
  if (shared) return shared[0];
  const [, deck, rest] = /^deck ([12]) (.+)$/.exec(script) ?? [];
  const known = DECK_ACTIONS.find(([, s]) => s === rest);
  return known ? `${known[0]}, deck ${deck}` : script;
}

const LONE = /^(Alt|Control|Shift|Meta|OS)(Left|Right)?$|^(CapsLock|NumLock|ContextMenu|Fn)$/;
/** Null when a combination can carry a command, an empty text while only Alt, Ctrl or Shift is down, or else the reason. */
export function keyProblem(e: KeyLike): string | null {
  if (LONE.test(e.code)) return '';
  if (e.metaKey) return 'Combinations with the Windows key belong to Windows. Choose another one.';
  const plain = !e.altKey && !e.ctrlKey;
  if (plain && ['Escape', 'Tab', 'Space', 'Enter', 'NumpadEnter', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.code)) return 'That key already moves you around the screen. Add Alt or Ctrl to it.';
  if ((e.altKey && e.code === 'F4') || (e.altKey && ['Tab', 'Escape', 'Space'].includes(e.code)) || e.code === 'F10') return 'Windows keeps that one for itself. Choose another one.';
  if (e.code === 'F11') return 'That key switches the full screen on and off. Choose another one.';
  if (e.ctrlKey && !e.altKey && ['KeyC', 'KeyV', 'KeyX', 'KeyA', 'KeyZ'].includes(e.code)) return 'You need that one for writing. Choose another one.';
  return null;
}

/** Gives a command a new key. Its old keys fall free, and whatever was on the new one is told. */
export function moveKey(own: Record<string, string>, script: string, combo: string): { own: Record<string, string>; lost: string | null } {
  const lost = keyMap(own).get(combo) ?? null;
  const next = withoutKey(own, script);
  if (DEFAULT_KEYS[combo] === script) delete next[combo]; else next[combo] = script;
  return { own: next, lost: lost === script ? null : lost };
}

/** Takes every key away from a command. */
export function withoutKey(own: Record<string, string>, script: string): Record<string, string> {
  const next = Object.fromEntries(Object.entries(own).filter(([, s]) => s !== script));
  for (const [combo, s] of Object.entries(DEFAULT_KEYS)) if (s === script && next[combo] === undefined) next[combo] = '';
  return next;
}

/** The key a command had when the app was new, wherever that key is now. */
export function resetKey(own: Record<string, string>, script: string): Record<string, string> {
  const next = Object.fromEntries(Object.entries(own).filter(([, s]) => s !== script));
  for (const [combo, s] of Object.entries(DEFAULT_KEYS)) if (s === script) delete next[combo];
  return next;
}

/** The combination the player chose for a command, if there is one. */
export const ownKeyFor = (own: Record<string, string>, script: string): string | null => Object.entries(own).find(([, s]) => s === script)?.[0] ?? null;

export interface KeyLike { code: string; altKey: boolean; ctrlKey: boolean; shiftKey: boolean; metaKey?: boolean }

export const comboOf = (e: KeyLike): string => `${e.ctrlKey ? 'Ctrl+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.altKey ? 'Alt+' : ''}${e.code}`;

const NAMES: Record<string, string> = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`',
  ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Space: 'Space',
};
/** "Alt+KeyQ" as the player reads it: "Alt+Q". */
export const comboName = (combo: string): string => combo.split('+').map((part) => NAMES[part] ?? part.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ')).join('+');

/** The player's own keys on top of the defaults. An empty command switches a default off. */
export function keyMap(own: Record<string, string>): Map<string, string> {
  const map = new Map(Object.entries(DEFAULT_KEYS));
  for (const [combo, script] of Object.entries(own)) { if (script) map.set(combo, script); else map.delete(combo); }
  return map;
}

/** The key the player can press for a command, for tooltips. */
export function keyFor(map: Map<string, string>, script: string): string | null {
  for (const [combo, s] of map) if (s === script && !combo.startsWith('Shift+')) return comboName(combo);
  return null;
}
