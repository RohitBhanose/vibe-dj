import type { StretchModule } from './vendor/signalsmith-core';

/** Fills `target` with `target.length` samples of channel `channel`, starting at track sample `start`. */
export type ReadChannel = (channel: number, start: number, target: Float32Array) => void;

/** Measured on click tracks: the attack of a stretched hit comes out this much late, so ask for it earlier. */
const ATTACK_LAG = 0.0015;

/**
 * Key lock. Every call hands the stretcher a window of the track around the wanted position,
 * so it follows jumps, loops and tempo moves without a clock of its own.
 */
export class Stretcher {
  private channels = 0;
  private length = 0;
  private input: number[] = [];
  private output: number[] = [];
  private inputLatency = 0;
  /** Samples between asking for a position and hearing it. */
  latency = 0;
  readonly interval: number;

  constructor(private readonly module: StretchModule, private readonly sampleRate: number) {
    module._main();
    this.interval = Math.round(0.025 * sampleRate);
  }

  configure(channels: number): void {
    if (channels === this.channels) return;
    this.channels = channels;
    this.module._configure(channels, Math.round(0.1 * this.sampleRate), this.interval, true);
    this.module._reset();
    this.inputLatency = this.module._inputLatency();
    this.latency = this.module._outputLatency();
    this.length = this.inputLatency + this.latency;
    const pointer = this.module._setBuffers(channels, this.length);
    this.input = Array.from({ length: channels }, (_, c) => pointer + this.length * 4 * c);
    this.output = Array.from({ length: channels }, (_, c) => pointer + this.length * 4 * (c + channels));
    this.module._setTransposeSemitones(0, 0.2);
  }

  reset(): void {
    this.module._reset();
  }

  /** `ahead` is the track sample that should be heard `latency` samples from now. */
  process(read: ReadChannel, ahead: number, rate: number, frames: number): void {
    const memory = this.memory();
    const start = Math.round(ahead + ATTACK_LAG * this.sampleRate + this.inputLatency) - this.length;
    for (let c = 0; c < this.channels; c++) read(c, start, new Float32Array(memory, this.input[c]!, this.length));
    this.module._seek(this.length, rate);
    this.module._process(0, frames);
  }

  result(channel: number, frames: number): Float32Array {
    return new Float32Array(this.memory(), this.output[channel]!, frames);
  }

  private memory(): ArrayBuffer {
    return (this.module.exports ? this.module.exports.memory.buffer : this.module.HEAP8.buffer) as ArrayBuffer;
  }
}
