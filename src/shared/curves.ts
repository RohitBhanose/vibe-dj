import type { CrossfaderCurve, DeckId } from './types';
import { clamp } from './music';

export const dbToGain = (db: number): number => 10 ** (db / 20);
export const gainToDb = (gain: number): number => (gain <= 1e-7 ? -140 : 20 * Math.log10(gain));

const DETENT = 0.008;

/** EQ knob, 0 to 1 with 0.5 flat. Full left is silence, full right is +9 dB. */
export function eqGain(knob: number): number {
  if (Math.abs(knob - 0.5) < DETENT) return 1;
  if (knob > 0.5) return dbToGain((knob - 0.5) * 18);
  if (knob <= 0.002) return 0;
  return (knob / 0.5) ** 2.2;
}

/** Gain knob, 0 to 1 with 0.5 at 0 dB. Full left is silence, full right is +12 dB. */
export function trimGain(knob: number): number {
  if (Math.abs(knob - 0.5) < DETENT) return 1;
  if (knob > 0.5) return dbToGain((knob - 0.5) * 24);
  return (knob / 0.5) ** 2;
}

/** The knob position that gives a trim of `db`. */
export const trimKnob = (db: number): number =>
  clamp(db >= 0 ? 0.5 + db / 24 : 0.5 * Math.sqrt(dbToGain(db)), 0, 1);

export interface FilterSetting { lowpass: number; highpass: number; active: boolean }
const FILTER_DEAD = 0.02;

/** Filter knob, 0 to 1 with 0.5 off. Left closes a low-pass, right closes a high-pass. */
export function filterSetting(knob: number): FilterSetting {
  const x = (knob - 0.5) * 2;
  if (Math.abs(x) <= FILTER_DEAD * 2) return { lowpass: 20000, highpass: 20, active: false };
  const amount = (Math.abs(x) - FILTER_DEAD * 2) / (1 - FILTER_DEAD * 2);
  return x < 0
    ? { lowpass: 20000 * (110 / 20000) ** amount, highpass: 20, active: true }
    : { lowpass: 20000, highpass: 20 * (5500 / 20) ** amount, active: true };
}

export const faderGain = (position: number): number => clamp(position, 0, 1) ** 1.5;

/** Crossfader, 0 is fully left. */
export function crossfaderGain(position: number, deck: DeckId, curve: CrossfaderCurve): number {
  const toward = deck === 0 ? 1 - position : position;
  if (curve === 'scratch') return clamp(toward / 0.05, 0, 1);
  return toward >= 0.5 ? 1 : Math.sin((toward / 0.5) * (Math.PI / 2)) ** 1.5;
}

/** About 2 dB of headroom. */
export const MASTER_DEFAULT = dbToGain(-2);

/** One turn of a record at 33 1/3 rpm. */
export const SECONDS_PER_TURN = 1.8;
