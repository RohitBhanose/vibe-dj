import { SAMPLE_NAMES } from '@/pack/samples';
import { formatTime } from '@/shared/music';
import type { DeckId } from '@/shared/types';
import type { Desk } from './desk';
import type { Gear } from './gear';

export type PadPage = 'hotcues' | 'beatjump' | 'looproll' | 'stems' | 'stemsfx' | 'slicer' | 'sampler' | 'savedloops' | 'custom';

export interface Pad { label: string; script: string; clear?: string }
export interface PadView { label: string; detail: string; lit: boolean; filled: boolean; /** A part of the song that is taken out. */ out: boolean; script: string; clear: string | null }

const beats = (n: number): string => (n < 1 ? `1/${Math.round(1 / n)}` : String(n));

const JUMPS = [-1, 1, -4, 4, -16, 16, -32, 32];
const ROLLS = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8];

export const PAD_PAGES: { id: PadPage; name: string; gear: Gear; about: string }[] = [
  { id: 'hotcues', name: 'Hot Cues', gear: 'hotcue', about: 'Empty pad: mark this spot. Filled pad: jump there. Shift-click clears it.' },
  { id: 'beatjump', name: 'Beatjump', gear: 'beatjump', about: 'Jump back or forward by whole beats without losing the groove.' },
  { id: 'looproll', name: 'Loop Roll', gear: 'looproll', about: 'Repeats while you hold, then carries on where the song would have been.' },
  { id: 'savedloops', name: 'Saved Loops', gear: 'savedloops', about: 'Empty pad: keep this loop. Filled pad: jump into it. Shift-click clears it.' },
  { id: 'stems', name: 'Stems', gear: 'stems', about: 'Press a part to take it out, and again to bring it back: vocal, drums, bass, instruments (Instru), or only the kick or the hi-hat of the drums.' },
  { id: 'stemsfx', name: 'Stems+FX', gear: 'stemsfx', about: 'A stem and an effect in one press. The bottom row works while you hold.' },
  { id: 'slicer', name: 'Slicer', gear: 'slicer', about: 'The eight beats around the needle, one per pad. Hold to repeat one.' },
  { id: 'sampler', name: 'Sampler', gear: 'sampler', about: 'Eight sounds to throw over the mix.' },
  { id: 'custom', name: 'Custom', gear: 'custom', about: 'Your own commands. Click an empty pad to write one.' },
];

const STEM_PADS: Pad[] = [
  { label: 'Vocal', script: "mute_stem 'vocal'" }, { label: 'Drums', script: "mute_stem 'drums'" },
  { label: 'Bass', script: "mute_stem 'bass'" }, { label: 'Instru', script: "mute_stem 'melody'" },
  { label: 'Acapella', script: "only_stem 'vocal'" }, { label: 'Kick', script: "mute_stem 'kick'" },
  { label: 'Hi-hat', script: "mute_stem 'hihat'" }, { label: 'All back', script: 'all_stems' },
];

const STEM_FX_PADS: Pad[] = [
  { label: 'Echo vocal out', script: "effect_active 'echo' on & mute_stem 'vocal' on & wait 2bt & effect_active 'echo' off" },
  { label: 'Echo drums out', script: "effect_active 'echo' on & mute_stem 'drums' on & wait 2bt & effect_active 'echo' off" },
  { label: 'Wash melody out', script: "effect_active 'reverb' on & mute_stem 'melody' on & wait 2bt & effect_active 'reverb' off" },
  { label: 'All back', script: "all_stems & effect_active 'echo' off" },
  { label: 'Vocal + echo', script: "only_stem 'vocal' while_pressed & effect_active 'echo' on while_pressed" },
  { label: 'Vocal + reverb', script: "only_stem 'vocal' while_pressed & effect_active 'reverb' on while_pressed" },
  { label: 'Drums + cut', script: "only_stem 'drums' while_pressed & effect_active 'cut' on while_pressed" },
  { label: 'Melody + flanger', script: "only_stem 'melody' while_pressed & effect_active 'flanger' on while_pressed" },
];

/** What the eight pads do on a page. Everything is a command the player could have written themselves. */
export function padsOf(desk: Desk, page: PadPage): Pad[] {
  const eight = (make: (n: number) => Pad): Pad[] => Array.from({ length: 8 }, (_, i) => make(i));
  switch (page) {
    case 'hotcues': return eight((i) => ({ label: String(i + 1), script: `hot_cue ${i + 1}`, clear: `delete_cue ${i + 1}` }));
    case 'beatjump': return JUMPS.map((n) => ({ label: `${n > 0 ? 'Forward' : 'Back'} ${Math.abs(n)}`, script: `beatjump ${n > 0 ? '+' : ''}${n}` }));
    case 'looproll': return ROLLS.map((n) => ({ label: beats(n), script: `loop_roll ${beats(n)}` }));
    case 'savedloops': return eight((i) => ({ label: String(i + 1), script: `saved_loop ${i + 1}`, clear: `loop_delete ${i + 1}` }));
    case 'stems': return STEM_PADS;
    case 'stemsfx': return STEM_FX_PADS;
    case 'slicer': return eight((i) => ({ label: `Beat ${i + 1}`, script: `slicer ${i + 1}` }));
    case 'sampler': return eight((i) => ({ label: desk.sampleNames[i] ?? SAMPLE_NAMES[i]!, script: `sampler_play ${i + 1}`, clear: `sampler_stop ${i + 1}` }));
    case 'custom': return eight((i) => ({ label: desk.settings.customPads[i]?.label ?? '', script: desk.settings.customPads[i]?.script ?? '' }));
  }
}

export function padViews(desk: Desk, deck: DeckId): PadView[] {
  const page = desk.padPage[deck];
  const state = desk.engine.decks[deck];
  const count = desk.can('hotcues') ? 8 : 1;
  return padsOf(desk, page).slice(0, count).map((pad, i): PadView => {
    let { label } = pad;
    let detail = '';
    let filled = pad.script !== '';
    let lit = desk.scripts.lit(pad.script, deck);
    // A lamp would say that the part is playing, so a part that is out goes dark.
    const out = page === 'stems' && lit && pad.script.startsWith('mute_stem');
    if (out) { lit = false; detail = 'out'; }
    if (page === 'hotcues') {
      const cue = state.hotCues[i];
      filled = Boolean(cue);
      detail = cue ? cue.label ?? formatTime(cue.time) : 'Set';
      lit = state.hotCueHeld === i;
    } else if (page === 'savedloops') {
      const loop = state.savedLoops[i];
      filled = Boolean(loop);
      detail = loop ? `${beats(loop.beats)} at ${formatTime(loop.start)}` : 'Save';
      lit = Boolean(loop && state.loop && Math.abs(state.loop.start - loop.start) < 0.005);
    } else if (page === 'custom' && !pad.script) label = 'Add';
    return { label, detail, filled, lit: filled && lit, out, script: pad.script, clear: pad.clear ?? null };
  });
}

/** The pages the player can flip through at their level. */
export const openPages = (desk: Desk): typeof PAD_PAGES => PAD_PAGES.filter((p) => desk.can(p.gear));
