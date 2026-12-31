import { beatAt, clamp, mod } from '@/shared/music';
import { AUDIO } from '@/shared/tuning';
import type { AudioPart, DrumName, Grid, StemName } from '@/shared/types';
import { STEMS } from '@/shared/types';
import { DrumSplit } from './drum-split';
import type { Stretcher } from './stretch';

export type DeckMode = 'normal' | 'scratch' | 'spin' | 'brake';

/** Positions are in samples of the track. `at` is an exact audio time in seconds. */
export type DeckAction =
  | { type: 'load'; parts: AudioPart[]; length: number; owned?: boolean }
  /** The same song in other parts, usually its finished stems. It plays on. */
  | { type: 'swap'; parts: AudioPart[]; length: number; owned?: boolean }
  | { type: 'unload' }
  | { type: 'play'; position?: number }
  | { type: 'pause'; position?: number }
  | { type: 'seek'; position: number }
  | { type: 'rate'; value: number }
  | { type: 'bend'; value: number }
  | { type: 'keyLock'; on: boolean }
  | { type: 'loop'; start: number; end: number; slip: boolean }
  | { type: 'loopOff'; back: boolean }
  | { type: 'slip'; on: boolean }
  | { type: 'scratch'; velocity: number }
  | { type: 'scratchEnd' }
  | { type: 'spin'; seconds: number }
  | { type: 'brake' }
  | { type: 'stem'; stem: StemName; gain: number }
  | { type: 'drum'; drum: DrumName; gain: number }
  | { type: 'grid'; grid: Grid | null }
  | { type: 'gate'; on: boolean; amount: number; beats: number };

export type DeckCommand = DeckAction & { at?: number; seq: number };

export interface DeckReport {
  /** Ideal position in samples at audio time `time`. */
  position: number;
  rate: number;
  playing: boolean;
  time: number;
  mode: DeckMode;
  loop: { start: number; end: number } | null;
  slip: number | null;
  /** Number of the last command carried out. */
  seq: number;
}

const CHUNK = 128;

/**
 * The transport and voice of one deck. The audio worklet renders with it, and the test simulator
 * runs the same class without output, so both agree on every position.
 */
export class DeckCore {
  position = 0;
  playing = false;
  mode: DeckMode = 'normal';
  length = 0;
  loop: { start: number; end: number } | null = null;
  slipPosition: number | null = null;
  seq = 0;

  private rate = 1;
  private bend = 0;
  private keyLock = true;
  private slipOn = false;
  private velocity = 0;
  private scratchTarget = 0;
  private modeStart = 0;
  private modeElapsed = 0;
  private modeSeconds = 1;

  private parts: AudioPart[] = [];
  /** Gets the sound of a song that has left the deck. It is not read any more after that. */
  onDone: ((parts: AudioPart[]) => void) | null = null;
  private channelMap: { samples: AudioPart['channels'][number]; scale: number; part: number; side: 0 | 1 | 2 }[] = [];
  private readonly stemTarget: Record<StemName, number> = { vocal: 1, drums: 1, bass: 1, melody: 1 };
  private stemGain: number[] = [];
  private readonly drumTarget: Record<DrumName, number> = { kick: 1, hihat: 1 };
  /** How much of the split is heard, then the kick and the hi-hat in it. */
  private drumGain: [number, number, number] = [0, 1, 1];
  private readonly drumSplit: DrumSplit;
  private readonly drumRamps = [new Float32Array(CHUNK), new Float32Array(CHUNK), new Float32Array(CHUNK)] as const;
  private readonly line = new Float32Array(CHUNK);
  private queue: DeckCommand[] = [];

  private grid: Grid | null = null;
  private gate = { on: false, amount: 0, beats: 0.5 };
  private gateGain = 1;

  private stretcher: Stretcher | null = null;
  private warm = 0;
  private stretchMix = 0;

  private readonly fadeOut: number;
  private readonly fadeIn: number;
  private fadeInLeft = 0;
  private tailLeft = 0;
  private readonly tail: [Float32Array, Float32Array];
  private readonly scratchBuffer: [Float32Array, Float32Array];
  private readonly positions = new Float64Array(CHUNK);
  private readonly gainRamp = new Float32Array(CHUNK);

  constructor(private readonly sampleRate: number) {
    this.fadeOut = Math.round((AUDIO.fadeOutMs / 1000) * sampleRate);
    this.fadeIn = Math.round((AUDIO.fadeInMs / 1000) * sampleRate);
    this.drumSplit = new DrumSplit(AUDIO.kickSplit, sampleRate);
    this.tail = [new Float32Array(this.fadeOut), new Float32Array(this.fadeOut)];
    this.scratchBuffer = [new Float32Array(CHUNK), new Float32Array(CHUNK)];
  }

  setStretcher(stretcher: Stretcher): void {
    this.stretcher = stretcher;
    if (this.channelMap.length > 0) stretcher.configure(this.channelMap.length);
    this.restartStretch();
  }

  post(command: DeckCommand): void {
    // A stop, or a newer start, overtakes the starts and jumps that are still waiting for their time.
    // Without this a deck paused within milliseconds of Play would start after all.
    if (command.type === 'pause' || command.type === 'play' || command.type === 'load' || command.type === 'unload') {
      const from = command.at ?? -Infinity;
      this.queue = this.queue.filter((c) => (c.type !== 'play' && c.type !== 'seek') || c.at! < from);
    }
    if (command.at === undefined) {
      this.run(command, 0);
      return;
    }
    const at = command.at;
    const index = this.queue.findIndex((c) => c.at! > at);
    if (index < 0) this.queue.push(command);
    else this.queue.splice(index, 0, command);
  }

  /** Speed at this moment, signed. */
  currentRate(): number {
    return this.mode === 'normal' ? this.rate * (1 + this.bend) : this.velocity;
  }

  report(time: number): DeckReport {
    return {
      position: this.position, rate: this.playing || this.mode === 'scratch' ? this.currentRate() : 0, playing: this.playing, time,
      mode: this.mode, loop: this.loop, slip: this.slipPosition, seq: this.seq,
    };
  }

  /** Advance by `frames`. With `out` null only the transport moves. */
  process(out: [Float32Array, Float32Array] | null, frames: number, time: number): void {
    if (out) { out[0].fill(0, 0, frames); out[1].fill(0, 0, frames); }
    let done = 0;
    while (done < frames) {
      const now = time + done / this.sampleRate;
      this.runDue(now);
      let n = Math.min(frames - done, out ? CHUNK : frames);
      const next = this.queue[0];
      if (next) n = Math.min(n, Math.max(1, Math.ceil((next.at! - now) * this.sampleRate - 1e-6)));
      done += this.advance(out, done, n);
    }
  }

  /** Carry out every command whose time has come, correcting for the part of a block that has passed. */
  runDue(now: number): void {
    while (this.queue.length > 0 && this.queue[0]!.at! <= now + 1e-9) {
      const command = this.queue.shift()!;
      this.run(command, (now - command.at!) * this.sampleRate);
    }
  }

  private giveBack(): void {
    const { parts } = this;
    this.parts = [];
    this.channelMap = [];
    if (parts.length > 0) this.onDone?.(parts);
  }

  private run(command: DeckCommand, late: number): void {
    this.seq = Math.max(this.seq, command.seq);
    switch (command.type) {
      case 'load':
        this.cut();
        this.stopMotion();
        this.giveBack();
        this.parts = command.parts;
        this.length = command.length;
        this.position = 0;
        this.playing = false;
        this.grid = null;
        this.loop = null;
        this.slipPosition = null;
        this.bend = 0;
        for (const stem of STEMS) this.stemTarget[stem] = 1;
        this.drumTarget.kick = this.drumTarget.hihat = 1;
        this.drumGain = [0, 1, 1];
        this.mapChannels();
        break;
      case 'swap':
        if (this.length === 0) { this.onDone?.(command.parts); break; }
        this.cut();
        this.giveBack();
        this.parts = command.parts;
        this.length = command.length;
        this.mapChannels();
        break;
      case 'unload':
        this.cut();
        this.stopMotion();
        this.playing = false;
        this.giveBack();
        this.length = 0;
        this.position = 0;
        this.loop = null;
        this.slipPosition = null;
        break;
      case 'play':
        if (this.length === 0) break;
        this.cut();
        this.stopMotion();
        if (command.position !== undefined) this.position = command.position;
        this.position += late * this.rate;
        this.playing = true;
        break;
      case 'pause':
        this.cut();
        this.stopMotion();
        this.playing = false;
        this.slipPosition = null;
        if (command.position !== undefined) this.position = command.position;
        break;
      case 'seek':
        this.cut();
        this.position = command.position + (this.playing ? late * this.currentRate() : 0);
        break;
      case 'rate': this.rate = command.value; break;
      case 'bend': this.bend = command.value; break;
      case 'keyLock': this.keyLock = command.on; break;
      case 'loop':
        if (command.end - command.start < 8) break;
        if (command.slip || this.slipOn) this.slipPosition ??= this.position;
        this.loop = { start: command.start, end: command.end };
        if (this.position >= command.end) {
          this.cut();
          this.position = command.start + mod(this.position - command.start, command.end - command.start);
        }
        break;
      case 'loopOff':
        this.loop = null;
        if (command.back || this.slipOn) this.returnFromSlip();
        break;
      case 'slip':
        this.slipOn = command.on;
        if (command.on && (this.loop || this.mode === 'scratch')) this.slipPosition ??= this.position;
        if (!command.on && !this.loop && this.mode !== 'scratch') this.slipPosition = null;
        break;
      case 'scratch':
        if (this.length === 0) break;
        if (this.mode !== 'scratch') {
          const from = this.playing ? this.currentRate() : 0;
          this.cut();
          if (this.slipOn && this.playing) this.slipPosition ??= this.position;
          this.mode = 'scratch';
          this.velocity = from;
        }
        this.scratchTarget = clamp(command.velocity, -60, 60);
        break;
      case 'scratchEnd':
        if (this.mode !== 'scratch') break;
        this.cut();
        this.stopMotion();
        if (this.slipOn && !this.loop) this.returnFromSlip();
        break;
      case 'spin':
      case 'brake':
        if (!this.playing || this.length === 0) break;
        this.cut();
        this.velocity = command.type === 'spin' ? -AUDIO.backspinSpeed : this.currentRate();
        this.modeStart = this.velocity;
        this.modeElapsed = 0;
        this.modeSeconds = command.type === 'spin' ? command.seconds : AUDIO.brakeSeconds;
        this.mode = command.type;
        this.loop = null;
        break;
      case 'stem': this.stemTarget[command.stem] = command.gain; break;
      case 'drum': this.drumTarget[command.drum] = command.gain; break;
      case 'grid': this.grid = command.grid; break;
      case 'gate': this.gate = { on: command.on, amount: command.amount, beats: command.beats }; break;
    }
  }

  private mapChannels(): void {
    this.stemGain = this.parts.map((part) => (part.stem === 'mix' ? 1 : this.stemTarget[part.stem]));
    this.channelMap = this.parts.flatMap((part, p) => part.channels.map((samples, c) => ({
      samples, part: p, scale: samples instanceof Int16Array ? 1 / 32767 : 1,
      side: (part.channels.length === 1 ? 2 : c) as 0 | 1 | 2,
    })));
    if (this.channelMap.length > 0) this.stretcher?.configure(this.channelMap.length);
    this.restartStretch();
  }

  private returnFromSlip(): void {
    if (this.slipPosition === null) return;
    if (this.playing) {
      this.cut();
      this.position = this.slipPosition;
    }
    this.slipPosition = null;
  }

  private stopMotion(): void {
    this.mode = 'normal';
    this.velocity = 0;
    this.scratchTarget = 0;
  }

  /** The sound that is leaving keeps going for a few ms under a fade, and what follows fades in. */
  private cut(): void {
    this.captureTail(true);
    this.restartStretch();
  }

  private captureTail(withStretch: boolean): void {
    const [left, right] = this.tail;
    const kept = this.tailLeft;
    const offset = this.fadeOut - kept;
    for (let i = 0; i < this.fadeOut; i++) {
      left[i] = i < kept ? left[i + offset]! : 0;
      right[i] = i < kept ? right[i + offset]! : 0;
    }
    this.tailLeft = this.fadeOut;
    const moving = this.playing || this.mode === 'scratch';
    if (moving && this.channelMap.length > 0) {
      const level = 1 - this.fadeInLeft / this.fadeIn;
      const saved = { position: this.position, velocity: this.velocity, gate: this.gateGain, gains: [...this.stemGain], drums: this.drumGain, mix: this.stretchMix, warm: this.warm };
      this.drumSplit.save();
      this.drumGain = [...saved.drums];
      for (let done = 0; done < this.fadeOut; done += CHUNK) {
        const n = Math.min(CHUNK, this.fadeOut - done);
        this.fillPositions(n);
        const [l, r] = this.scratchBuffer;
        l.fill(0); r.fill(0);
        this.voice(l, r, 0, n, withStretch);
        for (let i = 0; i < n; i++) {
          const fade = level * (1 - (done + i + 1) / this.fadeOut);
          left[done + i]! += l[i]! * fade;
          right[done + i]! += r[i]! * fade;
        }
      }
      this.position = saved.position;
      this.velocity = saved.velocity;
      this.gateGain = saved.gate;
      this.stemGain = saved.gains;
      this.drumGain = saved.drums;
      this.drumSplit.restore();
      this.stretchMix = saved.mix;
      this.warm = saved.warm;
    }
    this.fadeInLeft = this.fadeIn;
  }

  private restartStretch(): void {
    this.stretchMix = 0;
    this.warm = -1;
  }

  private advance(out: [Float32Array, Float32Array] | null, offset: number, wanted: number): number {
    let n = wanted;
    const moving = this.length > 0 && (this.playing || this.mode === 'scratch');
    if (!moving) {
      if (out) this.addTail(out, offset, n);
      return n;
    }
    if (this.mode === 'normal') {
      const speed = this.currentRate();
      if (this.loop && speed > 0) {
        // The switch happens a fade-in early, so the first hit of the loop arrives at full level.
        const lead = this.stretchMix === 1 ? 0 : Math.min(this.fadeIn * speed, (this.loop.end - this.loop.start) / 4);
        const left = (this.loop.end - lead - this.position) / speed;
        if (left <= 1e-6) {
          if (this.stretchMix < 1) this.captureTail(false);
          this.position -= this.loop.end - this.loop.start;
          return 0;
        }
        n = Math.min(n, Math.ceil(left));
      }
    } else {
      n = Math.min(n, out ? CHUNK : 32);
    }
    this.fillPositions(n);
    if (out) this.render(out, offset, n);
    if (this.slipPosition !== null && this.playing) this.slipPosition += this.rate * n;

    if (this.mode === 'spin' || this.mode === 'brake') {
      this.modeElapsed += n / this.sampleRate;
      if (this.modeElapsed >= this.modeSeconds) {
        this.captureTail(false);
        this.stopMotion();
        this.playing = false;
      }
    }
    if (this.playing && this.position >= this.length) {
      this.captureTail(true);
      this.stopMotion();
      this.playing = false;
      this.position = this.length;
      this.slipPosition = null;
    }
    if (this.position < 0 && this.mode !== 'normal') this.position = 0;
    return n;
  }

  /** Work out where the needle is for each of the next `n` samples, and move it there. */
  private fillPositions(n: number): void {
    const p = this.positions;
    const store = n <= CHUNK;
    if (this.mode === 'normal') {
      const speed = this.currentRate();
      if (store) for (let i = 0; i < n; i++) p[i] = this.position + i * speed;
      this.position += n * speed;
      return;
    }
    const smooth = 1 - Math.exp(-1 / ((AUDIO.scratchSmoothMs / 1000) * this.sampleRate));
    const total = this.modeSeconds * this.sampleRate;
    const elapsed = this.modeElapsed * this.sampleRate;
    for (let i = 0; i < n; i++) {
      if (store) p[i] = this.position;
      if (this.mode === 'scratch') this.velocity += (this.scratchTarget - this.velocity) * smooth;
      else {
        const left = Math.max(0, 1 - (elapsed + i) / total);
        this.velocity = this.modeStart * (this.mode === 'spin' ? left * left : left);
      }
      this.position += this.velocity;
    }
  }

  private render(out: [Float32Array, Float32Array], offset: number, n: number): void {
    const [l, r] = this.scratchBuffer;
    l.fill(0); r.fill(0);
    this.voice(l, r, 0, n, true);
    for (let i = 0; i < n; i++) {
      let level = 1;
      if (this.fadeInLeft > 0) {
        level = 1 - this.fadeInLeft / this.fadeIn;
        this.fadeInLeft--;
      }
      out[0][offset + i]! += l[i]! * level;
      out[1][offset + i]! += r[i]! * level;
    }
    this.addTail(out, offset, n);
  }

  private addTail(out: [Float32Array, Float32Array], offset: number, n: number): void {
    if (this.tailLeft === 0) return;
    const start = this.fadeOut - this.tailLeft;
    const count = Math.min(n, this.tailLeft);
    for (let i = 0; i < count; i++) {
      out[0][offset + i]! += this.tail[0][start + i]!;
      out[1][offset + i]! += this.tail[1][start + i]!;
    }
    this.tailLeft -= count;
  }

  private wantsStretch(): boolean {
    if (!this.stretcher || !this.keyLock || this.mode !== 'normal') return false;
    if (this.loop && this.loop.end - this.loop.start < 0.25 * this.sampleRate) return false;
    return Math.abs(this.currentRate() - 1) > AUDIO.keyLockBypass;
  }

  /** Where the needle will be `samples` from now, following the loop. */
  private ahead(from: number, samples: number, speed: number): number {
    const target = from + samples * speed;
    if (!this.loop || target < this.loop.end || from >= this.loop.end) return target;
    return this.loop.start + mod(target - this.loop.start, this.loop.end - this.loop.start);
  }

  /** Read the track at the prepared positions, through key lock where it is needed, into left and right. */
  private voice(left: Float32Array, right: Float32Array, offset: number, n: number, useStretch: boolean): void {
    const stretcher = this.stretcher;
    let stretching = false;
    if (stretcher && useStretch) {
      if (this.wantsStretch()) {
        if (this.warm < 0) {
          stretcher.reset();
          this.warm = stretcher.latency + stretcher.interval * 2;
        }
        const speed = this.currentRate();
        stretcher.process(this.readWindow, this.ahead(this.positions[0]!, stretcher.latency, speed), speed, n);
        this.warm = Math.max(0, this.warm - n);
        stretching = true;
      } else if (this.stretchMix > 0) {
        const speed = this.currentRate();
        stretcher.process(this.readWindow, this.ahead(this.positions[0]!, stretcher.latency, speed), speed, n);
        stretching = true;
      } else {
        this.warm = -1;
      }
    }
    const target = stretching && this.warm === 0 && this.wantsStretch() ? 1 : 0;
    const mixStep = 1 / (0.01 * this.sampleRate);
    const mixStart = this.stretchMix;
    const mixAt = (i: number): number => (target === 1 ? Math.min(1, mixStart + i * mixStep) : Math.max(0, mixStart - i * mixStep));
    this.stretchMix = mixAt(n);

    const stemStep = 1 - Math.exp(-1 / ((AUDIO.stemSmoothMs / 3000) * this.sampleRate));
    const ramp = this.gainRamp;
    let ready = -1;
    for (let c = 0; c < this.channelMap.length; c++) {
      const { samples, scale, part, side } = this.channelMap[c]!;
      const { stem } = this.parts[part]!;
      const { line } = this;
      if (part !== ready) {
        ready = part;
        if (stem === 'drums') this.rampDrums(n, stemStep);
        const goal = stem === 'mix' ? 1 : this.stemTarget[stem];
        let gain = this.stemGain[part]!;
        for (let i = 0; i < n; i++) {
          gain += (goal - gain) * stemStep;
          ramp[i] = gain;
        }
        this.stemGain[part] = Math.abs(goal - gain) < 1e-5 ? goal : gain;
      }
      const stretched = stretching ? stretcher!.result(c, n) : null;
      const length = samples.length;
      const direct = this.stretchMix < 1 || mixStart < 1;
      for (let i = 0; i < n; i++) {
        let value = 0;
        if (direct) {
          const p = this.positions[i]!;
          const k = Math.floor(p);
          const f = p - k;
          if (k >= 1 && k + 2 < length) {
            const y0 = samples[k - 1]!, y1 = samples[k]!, y2 = samples[k + 1]!, y3 = samples[k + 2]!;
            value = f === 0 ? y1 : y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0)));
          } else if (k >= 0 && k < length) {
            value = samples[k]!;
          }
          value *= scale;
        }
        if (stretched) {
          const m = mixAt(i);
          value = value * (1 - m) + stretched[i]! * m;
        }
        line[i] = value;
      }
      if (stem === 'drums') this.drumSplit.process(line, n, side === 1 ? 1 : 0, ...this.drumRamps);
      for (let i = 0; i < n; i++) {
        const value = line[i]! * ramp[i]!;
        if (side !== 1) left[offset + i]! += value;
        if (side !== 0) right[offset + i]! += value;
      }
    }
    this.applyGate(left, right, offset, n);
  }

  /** The drums are left exactly as they are while both halves are on. */
  private rampDrums(n: number, step: number): void {
    const { kick, hihat } = this.drumTarget;
    const goals = [kick === 1 && hihat === 1 ? 0 : 1, kick, hihat] as const;
    for (const k of [0, 1, 2] as const) {
      let gain = this.drumGain[k];
      const ramp = this.drumRamps[k];
      for (let i = 0; i < n; i++) { gain += (goals[k] - gain) * step; ramp[i] = gain; }
      this.drumGain[k] = Math.abs(goals[k] - gain) < 1e-5 ? goals[k] : gain;
    }
  }

  private readonly readWindow = (channel: number, start: number, target: Float32Array): void => {
    const { samples, scale } = this.channelMap[channel]!;
    const n = target.length;
    const from = Math.max(0, -start);
    const to = Math.min(n, samples.length - start);
    if (from > 0) target.fill(0, 0, Math.min(from, n));
    if (to < n) target.fill(0, Math.max(0, to));
    if (scale === 1) {
      if (to > from) target.set((samples as Float32Array).subarray(start + from, start + to), from);
    } else {
      for (let i = from; i < to; i++) target[i] = samples[start + i]! * scale;
    }
  };

  /** The Cut effect: a gate locked to the beat of the track, so it always follows the tempo. */
  private applyGate(left: Float32Array, right: Float32Array, offset: number, n: number): void {
    if (!this.gate.on && this.gateGain === 1) return;
    const step = 1 - Math.exp(-1 / (0.0012 * this.sampleRate));
    let goal = 1;
    for (let i = 0; i < n; i++) {
      if (i % 16 === 0) {
        goal = 1;
        if (this.gate.on && this.grid) {
          const phase = mod(beatAt(this.grid, this.positions[i]! / this.sampleRate) / this.gate.beats, 1);
          if (phase >= 0.5) goal = 1 - this.gate.amount;
        }
      }
      this.gateGain += (goal - this.gateGain) * step;
      left[offset + i]! *= this.gateGain;
      right[offset + i]! *= this.gateGain;
    }
    if (!this.gate.on && Math.abs(1 - this.gateGain) < 1e-4) this.gateGain = 1;
  }
}
