import type { AudioPart, OutputMode } from '@/shared/types';
import type { DeckAction, DeckReport } from './deck-core';

/** Deck 2 is the hidden house deck that keeps the room playing in the sandbox. */
export type Player = 0 | 1 | 2;

/** Everything after the deck itself, already converted from knob positions to audio values. */
export interface StripSettings {
  gain: number;
  high: number;
  mid: number;
  low: number;
  lowpass: number;
  highpass: number;
  /** Channel fader times crossfader. */
  volume: number;
  /** Send to the preview ear. */
  preview: number;
  /** 0 keeps the deck out of the room, for the sandbox. */
  room: number;
  flanger: { on: boolean; amount: number; seconds: number };
  echo: { on: boolean; amount: number; seconds: number };
  reverb: { on: boolean; amount: number; size: number };
  /** Echo Out: the dry sound is cut and only the echo is left. */
  dry: boolean;
}

export const FLAT_STRIP: StripSettings = {
  gain: 1, high: 1, mid: 1, low: 1, lowpass: 20000, highpass: 20, volume: 1, preview: 0, room: 1,
  flanger: { on: false, amount: 0.5, seconds: 4 },
  echo: { on: false, amount: 0.5, seconds: 0.5 },
  reverb: { on: false, amount: 0.5, size: 0.5 },
  dry: true,
};

export interface MeterReading { peaks: number[]; rms: number[]; clip: boolean; time: number }

/** What the engine needs from the world: a clock, three players and a mixer. */
export interface Backend {
  readonly sampleRate: number;
  now(): number;
  send(player: Player, command: DeckAction & { at?: number; seq: number }): void;
  /** Get the sound of a song ready, so that `load` and `swap` with `owned` can hand it over at once. */
  ahead?(parts: AudioPart[]): Promise<AudioPart[]>;
  onReport(listener: (player: Player, report: DeckReport) => void): void;
  onMeter(listener: (reading: MeterReading) => void): void;
  strip(player: Player, settings: StripSettings): void;
  master(level: number, preview: number, mode: OutputMode): void;
  limiter(on: boolean): void;
  sample(slot: number, gain: number, at?: number): void;
  stopSample(slot: number): void;
  /** `loud` reaches both ears, whatever the outputs are set to. */
  click(at: number, accent: boolean, loud?: boolean): void;
}
