/** The level at which each kind of control joins the desk (section 7 of the specification). */
export const GEAR = {
  load: 1, play: 1, cue: 1, volume: 1, crossfader: 1, tracks: 1, overview: 1,
  waves: 2, counter: 2, hotcue: 2, beat: 2,
  sync: 3, bpm: 3, key: 3,
  gain: 4, high: 4, mid: 4, low: 4, filter: 4, meters: 4, master: 4,
  pfl: 5, output: 5, preview: 5, pitch: 5, range: 5, nudge: 5, jog: 5, keylock: 5,
  loop: 6, hotcues: 6, beatjump: 6, looproll: 6, savedloops: 6, quantize: 6, stop: 6,
  effect: 7, echoout: 7, backspin: 7, brake: 7,
  stems: 8, stemsfx: 8, slicer: 8, sampler: 8,
  vinyl: 9, curve: 9, slip: 9,
  grid: 10, tags: 10, lists: 10, details: 10,
  custom: 11, scripts: 11, keys: 11, midi: 11,
  record: 12, sandbox: 12, mic: 12, limiter: 12, plan: 12,
} as const;
export type Gear = keyof typeof GEAR;
export const FULL_LEVEL = 12;

/** What the player reads when they reach for something that they do not have yet. */
export const GEAR_NAMES: Record<Gear, string> = {
  load: 'Load', play: 'Play', cue: 'Cue', volume: 'The channel fader', crossfader: 'The crossfader', tracks: 'The track list', overview: 'The overview',
  waves: 'The waveforms', counter: 'The beat counter', hotcue: 'The first hot cue', beat: 'A repair for the beat of your own songs', sync: 'Sync', bpm: 'BPM', key: 'The key',
  gain: 'Gain', high: 'The high knob', mid: 'The mid knob', low: 'The low knob', filter: 'The filter', meters: 'The level meters', master: 'The master volume',
  pfl: 'PFL', output: 'The output switch', preview: 'The preview volume', pitch: 'The tempo slider', range: 'The tempo range', nudge: 'Nudge', jog: 'The jog wheel', keylock: 'Key lock',
  loop: 'Loops', hotcues: 'The full set of hot cues', beatjump: 'Beatjump', looproll: 'Loop roll', savedloops: 'Saved loops', quantize: 'Quantize', stop: 'Stop',
  effect: 'Effects', echoout: 'Echo Out', backspin: 'Backspin', brake: 'Brake', stems: 'Stems', stemsfx: 'Stems with effects', slicer: 'The slicer', sampler: 'The sampler',
  vinyl: 'Vinyl mode', curve: 'The crossfader curve', slip: 'Slip', grid: 'The beatgrid editor', tags: 'Tags', lists: 'Lists', details: 'Track details',
  custom: 'Custom pads', scripts: 'Commands', keys: 'Your own keys', midi: 'MIDI', record: 'Recording', sandbox: 'The sandbox', mic: 'The microphone', limiter: 'The limiter', plan: 'The plan',
};

/** What joins the desk at a level. */
export const newGear = (level: number): Gear[] => (Object.keys(GEAR) as Gear[]).filter((gear) => GEAR[gear] === level);

/** The same in words: "the waveforms, the beat counter and the first hot cue". Names of buttons keep their capital. */
export function gearText(level: number): string {
  const names = newGear(level).map((gear) => GEAR_NAMES[gear].replace(/^(A|The|Loop|Loops|Saved|Effects|Stems|Vinyl|Tags|Lists|Track|Custom|Commands|Your|Recording)\b/, (word) => word.toLowerCase()));
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
