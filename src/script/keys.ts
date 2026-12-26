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

export interface KeyLike { code: string; altKey: boolean; ctrlKey: boolean; shiftKey: boolean; metaKey?: boolean }

export const comboOf = (e: KeyLike): string => `${e.ctrlKey ? 'Ctrl+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.altKey ? 'Alt+' : ''}${e.code}`;

const NAMES: Record<string, string> = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`',
  ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Space: 'Space',
};
/** "Alt+KeyQ" as he reads it: "Alt+Q". */
export const comboName = (combo: string): string => combo.split('+').map((part) => NAMES[part] ?? part.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ')).join('+');

/** His own keys on top of the defaults. An empty command switches a default off. */
export function keyMap(own: Record<string, string>): Map<string, string> {
  const map = new Map(Object.entries(DEFAULT_KEYS));
  for (const [combo, script] of Object.entries(own)) { if (script) map.set(combo, script); else map.delete(combo); }
  return map;
}

/** The key he can press for a command, for tooltips. */
export function keyFor(map: Map<string, string>, script: string): string | null {
  for (const [combo, s] of map) if (s === script && !combo.startsWith('Shift+')) return comboName(combo);
  return null;
}
