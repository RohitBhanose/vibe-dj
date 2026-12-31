import { AUDIO } from '@/shared/tuning';
import { DeckCore, type DeckCommand } from './deck-core';
import { buffersOf } from './song-memory';
import { Stretcher } from './stretch';
import createStretch from './vendor/signalsmith-core';

class DeckProcessor extends AudioWorkletProcessor {
  private readonly core = new DeckCore(sampleRate);
  private sinceReport = 0;
  private lastSeq = -1;

  constructor() {
    super();
    void createStretch().then((module) => {
      this.core.setStretcher(new Stretcher(module, sampleRate));
      this.port.postMessage({ ready: true });
    });
    this.core.onDone = (parts) => { const done = buffersOf(parts); this.port.postMessage({ done }, done); };
    this.port.onmessage = (event: MessageEvent<DeckCommand | { ping: number }>) => {
      if ('ping' in event.data) this.port.postMessage({ pong: event.data.ping });
      else this.core.post(event.data);
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [left, right] = outputs[0]!;
    if (!left || !right) return true;
    const frames = left.length;
    this.core.process([left, right], frames, currentTime);
    this.sinceReport += frames;
    if (this.sinceReport >= (AUDIO.reportMs / 1000) * sampleRate || this.core.seq !== this.lastSeq) {
      this.sinceReport = 0;
      this.lastSeq = this.core.seq;
      this.port.postMessage(this.core.report(currentTime + frames / sampleRate));
    }
    return true;
  }
}

/** Peak and RMS of every input about 60 times a second. The last input is the master, where clips are counted. */
class MeterProcessor extends AudioWorkletProcessor {
  private frames = 0;
  private peaks: number[] = [];
  private sums: number[] = [];
  private lastClip = -10;

  process(inputs: Float32Array[][]): boolean {
    inputs.forEach((channels, i) => {
      let peak = this.peaks[i] ?? 0;
      let sum = this.sums[i] ?? 0;
      for (const channel of channels) {
        for (let k = 0; k < channel.length; k++) {
          const value = channel[k]!;
          const size = value < 0 ? -value : value;
          if (size > peak) peak = size;
          sum += value * value;
        }
      }
      this.peaks[i] = peak;
      this.sums[i] = sum / Math.max(1, channels.length);
    });
    this.frames += 128;
    if (this.frames >= sampleRate / 60) {
      const master = this.peaks.length - 1;
      const clip = this.peaks[master]! >= 1 && currentTime - this.lastClip >= 1;
      if (clip) this.lastClip = currentTime;
      this.port.postMessage({ peaks: this.peaks, rms: this.sums.map((s) => Math.sqrt(s / this.frames)), clip, time: currentTime });
      this.peaks = this.peaks.map(() => 0);
      this.sums = this.sums.map(() => 0);
      this.frames = 0;
    }
    return true;
  }
}

/** Hands over the master as 16-bit stereo blocks while recording. It begins with the first sound, not with the button. */
class RecorderProcessor extends AudioWorkletProcessor {
  private active = false;
  private armed = false;
  private block = new Int16Array(8192);
  private filled = 0;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<'start' | 'stop'>) => {
      if (event.data === 'start') {
        this.armed = true;
        this.filled = 0;
      } else {
        this.flush();
        this.active = this.armed = false;
        this.port.postMessage({ stopped: currentTime });
      }
    };
  }

  private flush(): void {
    if (this.filled === 0) return;
    const pcm = this.block.slice(0, this.filled);
    this.port.postMessage({ pcm }, [pcm.buffer]);
    this.filled = 0;
  }

  process(inputs: Float32Array[][]): boolean {
    const left = inputs[0]?.[0];
    const right = inputs[0]?.[1] ?? left;
    if (this.armed && (left?.some((x) => Math.abs(x) > 1e-4) || right?.some((x) => Math.abs(x) > 1e-4))) {
      this.armed = false;
      this.active = true;
      this.port.postMessage({ started: currentTime });
    }
    if (!this.active) return true;
    for (let i = 0; i < 128; i++) {
      this.block[this.filled++] = Math.max(-1, Math.min(1, left?.[i] ?? 0)) * 32767;
      this.block[this.filled++] = Math.max(-1, Math.min(1, right?.[i] ?? 0)) * 32767;
      if (this.filled === this.block.length) this.flush();
    }
    return true;
  }
}

/** Optional safety limiter, offered after Gig 3. Looks 1.5 ms ahead so that peaks never pass the ceiling. */
class LimiterProcessor extends AudioWorkletProcessor {
  private enabled = false;
  private readonly size = Math.round(0.0015 * sampleRate);
  private readonly delay = [new Float32Array(this.size), new Float32Array(this.size)];
  private index = 0;
  private gain = 1;
  private hold = 0;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<boolean | { ping: number }>) => {
      if (typeof event.data === 'object') this.port.postMessage({ pong: event.data.ping });
      else this.enabled = event.data;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0]!;
    const output = outputs[0]!;
    const ceiling = 0.97;
    const attack = 1 - Math.exp(-5 / this.size);
    const release = 1 - Math.exp(-1 / (0.12 * sampleRate));
    for (let i = 0; i < output[0]!.length; i++) {
      const peak = Math.max(Math.abs(input[0]?.[i] ?? 0), Math.abs(input[1]?.[i] ?? 0));
      const wanted = this.enabled && peak > ceiling ? ceiling / peak : 1;
      if (wanted < this.gain) { this.gain += (wanted - this.gain) * attack; this.hold = this.size * 2; if (this.gain - wanted < 0.002) this.gain = wanted; }
      else if (this.hold > 0) this.hold--;
      else this.gain += (wanted - this.gain) * release;
      for (let c = 0; c < output.length; c++) {
        const line = this.delay[c]!;
        const held = line[this.index]!;
        line[this.index] = input[c]?.[i] ?? 0;
        output[c]![i] = this.enabled ? Math.max(-ceiling, Math.min(ceiling, held * this.gain)) : held;
      }
      this.index = (this.index + 1) % this.size;
    }
    return true;
  }
}

registerProcessor('vibe-deck', DeckProcessor);
registerProcessor('vibe-meter', MeterProcessor);
registerProcessor('vibe-recorder', RecorderProcessor);
registerProcessor('vibe-limiter', LimiterProcessor);
