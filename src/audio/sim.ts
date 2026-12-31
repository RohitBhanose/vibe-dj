import type { OutputMode } from '@/shared/types';
import { FLAT_STRIP, type Backend, type MeterReading, type Player, type StripSettings } from './backend';
import { DeckCore, type DeckAction, type DeckReport } from './deck-core';

/**
 * The engine without sound, on a clock that the tests move by hand. It runs the real deck transport,
 * so what a bot does here is what a hand does on the real desk.
 */
export class SimBackend implements Backend {
  readonly sampleRate = 44100;
  private time = 0;
  private readonly cores = [0, 1, 2].map(() => new DeckCore(this.sampleRate));
  private readonly strips: StripSettings[] = [0, 1, 2].map(() => structuredClone(FLAT_STRIP));
  private readonly peaks = [0, 0, 0];
  private level = 1;
  private lastClip = -10;
  private limited = false;
  private report: (player: Player, report: DeckReport) => void = () => undefined;
  private meter: (reading: MeterReading) => void = () => undefined;
  readonly samples: { slot: number; at: number }[] = [];

  now(): number { return this.time; }

  /** Peak of the loaded track, for a clip estimate that errs on the loud side like a real meter. */
  setPeak(player: Player, peak: number): void { this.peaks[player] = peak; }

  send(player: Player, command: DeckAction & { at?: number; seq: number }): void {
    const core = this.cores[player]!;
    core.post(command.type === 'load' || command.type === 'swap' ? { ...command, parts: [] } : command);
    core.runDue(this.time);
    this.report(player, core.report(this.time));
  }

  advance(seconds: number): void {
    const frames = Math.round(seconds * this.sampleRate);
    this.cores.forEach((core, i) => {
      core.process(null, frames, this.time);
      this.report(i as Player, core.report(this.time + frames / this.sampleRate));
    });
    this.time += frames / this.sampleRate;
    const levels = this.cores.map((core, i) => {
      const s = this.strips[i]!;
      return core.playing ? this.peaks[i]! * s.gain * Math.max(0.35 * s.high, 0.6 * s.mid, s.low) : 0;
    });
    const master = this.cores.reduce((sum, _, i) => sum + levels[i]! * this.strips[i]!.volume * this.strips[i]!.room, 0) * this.level;
    const clip = !this.limited && master >= 1 && this.time - this.lastClip >= 1;
    if (clip) this.lastClip = this.time;
    this.meter({ peaks: [levels[0]!, levels[1]!, master], rms: [levels[0]! / 4, levels[1]! / 4, master / 4], clip, time: this.time });
  }

  onReport(listener: (player: Player, report: DeckReport) => void): void { this.report = listener; }
  onMeter(listener: (reading: MeterReading) => void): void { this.meter = listener; }
  strip(player: Player, settings: StripSettings): void { this.strips[player] = structuredClone(settings); }
  master(level: number, _preview: number, _mode: OutputMode): void { this.level = level; }
  limiter(on: boolean): void { this.limited = on; }
  sample(slot: number, _gain: number, at?: number): void { this.samples.push({ slot, at: at ?? this.time }); }
  stopSample(): void { /* nothing sounds here */ }
  click(): void { /* nothing sounds here */ }
}
