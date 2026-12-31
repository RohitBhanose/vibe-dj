import { dbToGain } from '@/shared/curves';
import type { AudioPart, OutputMode } from '@/shared/types';
import { FLAT_STRIP, type Backend, type MeterReading, type Player, type StripSettings } from './backend';
import type { DeckAction, DeckReport } from './deck-core';
import { buffersOf, SongMemory } from './song-memory';
import workletUrl from './worklets.ts?worker&url';

const SMOOTH = 0.006;
const BUTTERWORTH_DB = 20 * Math.log10(Math.SQRT1_2);
/** The two stages of a fourth-order Butterworth filter. */
const STEEP_Q = [0.5411961, 1.3065630];
const LOW_SPLIT = 230;
const HIGH_SPLIT = 3200;
const TAIL_SECONDS = 4;

/** One mixer channel, in the order of section 4.2 of the specification. */
class Strip {
  readonly player: AudioWorkletNode;
  readonly meterTap: GainNode;
  readonly preview: GainNode;
  private readonly gain: GainNode;
  private readonly bands: { high: GainNode; mid: GainNode; low: GainNode };
  private readonly lowpass: BiquadFilterNode[];
  private readonly highpass: BiquadFilterNode[];
  private readonly flangeWet: GainNode;
  private readonly flangeRate: OscillatorNode;
  private readonly flangeFeedback: GainNode;
  private readonly fader: GainNode;
  private readonly dry: GainNode;
  private readonly echoIn: GainNode;
  private readonly echoDelay: DelayNode;
  private readonly echoLoop: GainNode;
  private readonly echoWet: GainNode;
  private readonly reverbIn: GainNode;
  private readonly reverbs: { size: number; gate: GainNode }[];
  private now: StripSettings = structuredClone(FLAT_STRIP);

  constructor(private readonly ctx: BaseAudioContext, room: AudioNode, previewBus: AudioNode, halls: { size: number; node: ConvolverNode }[]) {
    const gain = (value: number): GainNode => new GainNode(ctx, { gain: value });
    const biquad = (type: BiquadFilterType, frequency: number, Q = BUTTERWORTH_DB): BiquadFilterNode => new BiquadFilterNode(ctx, { type, frequency, Q });
    const chain = (...nodes: AudioNode[]): void => { for (let i = 1; i < nodes.length; i++) nodes[i - 1]!.connect(nodes[i]!); };

    this.player = new AudioWorkletNode(ctx, 'vibe-deck', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    this.gain = gain(1);
    this.player.connect(this.gain);

    // Linkwitz-Riley three-way split: 24 dB per octave at the low point, 48 at the high one, so a closed band
    // stays closed next to it. The all-passes keep the bands in step, so a flat EQ is truly flat.
    this.bands = { high: gain(1), mid: gain(1), low: gain(1) };
    const sum = gain(1);
    const upper = biquad('highpass', LOW_SPLIT);
    const steep = (type: 'lowpass' | 'highpass'): BiquadFilterNode[] =>
      [...STEEP_Q, ...STEEP_Q].map((q) => biquad(type, HIGH_SPLIT, 20 * Math.log10(q)));
    const align = STEEP_Q.map((q) => biquad('allpass', HIGH_SPLIT, q));
    chain(this.gain, biquad('lowpass', LOW_SPLIT), biquad('lowpass', LOW_SPLIT), ...align, this.bands.low, sum);
    chain(this.gain, biquad('highpass', LOW_SPLIT), upper);
    chain(upper, ...steep('lowpass'), this.bands.mid, sum);
    chain(upper, ...steep('highpass'), this.bands.high, sum);

    this.lowpass = [biquad('lowpass', 20000), biquad('lowpass', 20000, 2)];
    this.highpass = [biquad('highpass', 20), biquad('highpass', 20)];
    const filtered = gain(1);
    chain(sum, ...this.lowpass, ...this.highpass, filtered);

    const flangeDelay = new DelayNode(ctx, { maxDelayTime: 0.02, delayTime: 0.0035 });
    this.flangeRate = new OscillatorNode(ctx, { type: 'sine', frequency: 0.25 });
    const depth = gain(0.0028);
    chain(this.flangeRate, depth);
    depth.connect(flangeDelay.delayTime);
    this.flangeRate.start();
    this.flangeWet = gain(0);
    this.flangeFeedback = gain(0);
    this.meterTap = gain(1);
    chain(filtered, this.meterTap);
    chain(filtered, flangeDelay, this.flangeWet, this.meterTap);
    chain(flangeDelay, this.flangeFeedback, flangeDelay);

    this.preview = gain(0);
    chain(this.meterTap, this.preview, previewBus);
    this.fader = gain(1);
    this.dry = gain(1);
    chain(this.meterTap, this.fader, this.dry, room);

    // The echo line is always listening, so Echo Out has the last beat ready the moment it is pressed.
    this.echoIn = gain(1);
    this.echoDelay = new DelayNode(ctx, { maxDelayTime: 6, delayTime: 0.5 });
    this.echoLoop = gain(0);
    this.echoWet = gain(0);
    const damp = biquad('lowpass', 5200);
    const thin = biquad('highpass', 140);
    chain(this.fader, this.echoIn, this.echoDelay, this.echoWet, room);
    chain(this.echoDelay, damp, thin, this.echoLoop, this.echoDelay);

    this.reverbIn = gain(0);
    chain(this.fader, this.reverbIn);
    this.reverbs = halls.map(({ size, node }) => {
      const gate = gain(0);
      chain(this.reverbIn, gate, node);
      return { size, gate };
    });
  }

  private to(param: AudioParam, value: number, constant = SMOOTH): void {
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(value, t, constant);
  }

  apply(next: StripSettings): void {
    const was = this.now;
    if (next.gain !== was.gain) this.to(this.gain.gain, next.gain);
    if (next.high !== was.high) this.to(this.bands.high.gain, next.high);
    if (next.mid !== was.mid) this.to(this.bands.mid.gain, next.mid);
    if (next.low !== was.low) this.to(this.bands.low.gain, next.low);
    if (next.lowpass !== was.lowpass) for (const node of this.lowpass) this.to(node.frequency, next.lowpass, 0.012);
    if (next.highpass !== was.highpass) for (const node of this.highpass) this.to(node.frequency, next.highpass, 0.012);
    const level = next.volume * next.room;
    if (level !== was.volume * was.room) this.to(this.fader.gain, level, 0.003);
    if (next.preview !== was.preview) this.to(this.preview.gain, next.preview);
    if (next.dry !== was.dry) this.to(this.dry.gain, next.dry ? 1 : 0, 0.004);
    this.applyFlanger(next.flanger, was.flanger);
    this.applyEcho(next.echo, was.echo);
    this.applyReverb(next.reverb, was.reverb);
    this.now = structuredClone(next);
  }

  private applyFlanger(next: StripSettings['flanger'], was: StripSettings['flanger']): void {
    if (next.seconds !== was.seconds) this.to(this.flangeRate.frequency, 1 / Math.max(0.1, next.seconds));
    if (next.on !== was.on || next.amount !== was.amount) {
      this.to(this.flangeWet.gain, next.on ? 0.35 + next.amount * 0.5 : 0);
      this.to(this.flangeFeedback.gain, next.on ? next.amount * 0.6 : 0);
    }
  }

  private applyEcho(next: StripSettings['echo'], was: StripSettings['echo']): void {
    const t = this.ctx.currentTime;
    if (Math.abs(next.seconds - was.seconds) > 1e-6) this.to(this.echoDelay.delayTime, next.seconds, 0.03);
    if (next.on && (!was.on || next.amount !== was.amount)) {
      if (!was.on) for (const p of [this.echoIn.gain, this.echoLoop.gain, this.echoWet.gain]) p.cancelScheduledValues(t);
      this.to(this.echoIn.gain, 1);
      this.to(this.echoWet.gain, 0.25 + next.amount * 0.6);
      this.to(this.echoLoop.gain, 0.3 + next.amount * 0.45);
    } else if (!next.on && was.on) {
      // Stop feeding the line and let what is in it ring, then quietly get ready for the next time.
      this.to(this.echoIn.gain, 0);
      this.echoWet.gain.setTargetAtTime(0, t + TAIL_SECONDS, 0.05);
      this.echoLoop.gain.setTargetAtTime(0, t + TAIL_SECONDS, 0.05);
      this.echoIn.gain.setTargetAtTime(1, t + TAIL_SECONDS + 1, 0.01);
    }
  }

  private applyReverb(next: StripSettings['reverb'], was: StripSettings['reverb']): void {
    if (next.on === was.on && next.amount === was.amount && next.size === was.size) return;
    this.to(this.reverbIn.gain, next.on ? 0.2 + next.amount * 0.8 : 0);
    const best = this.reverbs.reduce((a, b) => (Math.abs(b.size - next.size) < Math.abs(a.size - next.size) ? b : a));
    for (const r of this.reverbs) this.to(r.gate.gain, r === best ? 1 : 0);
  }
}

/** A dense, darkening tail made from noise, quiet enough to sit under the dry sound. */
function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const length = Math.round(seconds * ctx.sampleRate);
  const buffer = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: ctx.sampleRate });
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let seed = 1234567 + c * 7919;
    let low = 0;
    let energy = 0;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const t = i / length;
      low += ((seed / 2147483648 - 1) - low) * (0.75 - 0.6 * t);
      data[i] = low * Math.exp(-6.2 * t) * Math.min(1, i / (0.004 * ctx.sampleRate));
      energy += data[i]! * data[i]!;
    }
    const scale = 0.5 / Math.sqrt(energy);
    for (let i = 0; i < length; i++) data[i]! *= scale;
  }
  return buffer;
}

export interface RecorderSink { onStart(time: number): void; onPcm(pcm: Int16Array): void; onStop(time: number): void }

export class AudioGraph implements Backend {
  readonly sampleRate: number;
  readonly previewStream: MediaStreamAudioDestinationNode | null;
  private readonly strips: Strip[];
  private readonly masterGain: GainNode;
  private readonly previewGain: GainNode;
  private readonly routes: Record<'split' | 'stereo' | 'second', GainNode[]>;
  private readonly limiterNode: AudioWorkletNode;
  private readonly recorder: AudioWorkletNode;
  private readonly samplerBus: GainNode;
  private readonly clickBus: GainNode;
  private readonly micBus: GainNode;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private readonly playing = new Map<number, { source: AudioBufferSourceNode; gain: GainNode }>();
  readonly slots: (AudioBuffer | null)[] = Array.from({ length: 8 }, () => null);
  private reportListener: (player: Player, report: DeckReport) => void = () => undefined;
  private meterListener: (reading: MeterReading) => void = () => undefined;
  private sink: RecorderSink | null = null;
  private readonly pongs = new Map<number, () => void>();
  private pings = 0;
  readonly ready: Promise<void>;

  static async create(ctx: BaseAudioContext): Promise<AudioGraph> {
    await ctx.audioWorklet.addModule(workletUrl);
    const graph = new AudioGraph(ctx);
    await graph.ready;
    return graph;
  }

  private constructor(readonly ctx: BaseAudioContext) {
    this.sampleRate = ctx.sampleRate;
    const room = new GainNode(ctx);
    const previewBus = new GainNode(ctx);
    // The decks share three rooms. Reverb is linear, so one of each sounds the same as one per deck.
    const halls = [0.8, 1.8, 3.4].map((seconds, i) => {
      const node = new ConvolverNode(ctx, { buffer: impulse(ctx, seconds), disableNormalization: true });
      node.connect(room);
      return { size: i / 2, node };
    });
    this.strips = [0, 1, 2].map(() => new Strip(ctx, room, previewBus, halls));

    this.masterGain = new GainNode(ctx, { gain: dbToGain(-2) });
    this.limiterNode = new AudioWorkletNode(ctx, 'vibe-limiter', { outputChannelCount: [2] });
    this.limiterNode.port.onmessage = (event: MessageEvent<{ pong: number }>) => this.pong(event.data.pong);
    this.samplerBus = new GainNode(ctx, { gain: 0.8 });
    this.micBus = new GainNode(ctx, { gain: 0 });
    this.clickBus = new GainNode(ctx, { gain: 0.5 });
    this.samplerBus.connect(room);
    this.micBus.connect(room);
    room.connect(this.masterGain).connect(this.limiterNode);

    const meter = new AudioWorkletNode(ctx, 'vibe-meter', { numberOfInputs: 3, numberOfOutputs: 1 });
    this.strips[0]!.meterTap.connect(meter, 0, 0);
    this.strips[1]!.meterTap.connect(meter, 0, 1);
    this.limiterNode.connect(meter, 0, 2);
    meter.port.onmessage = (event: MessageEvent<MeterReading>) => this.meterListener(event.data);
    meter.connect(ctx.destination);

    this.recorder = new AudioWorkletNode(ctx, 'vibe-recorder', { channelCount: 2, channelCountMode: 'explicit' });
    this.limiterNode.connect(this.recorder);
    this.recorder.connect(ctx.destination);
    this.recorder.port.onmessage = (event: MessageEvent<{ started?: number; stopped?: number; pcm?: Int16Array }>) => {
      const { started, stopped, pcm } = event.data;
      if (started !== undefined) this.sink?.onStart(started);
      if (pcm) this.sink?.onPcm(pcm);
      if (stopped !== undefined) this.sink?.onStop(stopped);
    };

    this.previewGain = new GainNode(ctx, { gain: 0.8 });
    previewBus.connect(this.previewGain);
    this.clickBus.connect(this.previewGain);

    // Split: the room in the left ear, the preview in the right.
    const mono = (from: AudioNode, side: 0 | 1, level: number): GainNode => {
      const down = new GainNode(ctx, { gain: level, channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
      const merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
      from.connect(down).connect(merge, 0, side);
      merge.connect(ctx.destination);
      return down;
    };
    const stereo = new GainNode(ctx, { gain: 0 });
    this.limiterNode.connect(stereo).connect(ctx.destination);
    const second = new GainNode(ctx, { gain: 0 });
    this.previewGain.connect(second);
    this.previewStream = typeof AudioContext !== 'undefined' && ctx instanceof AudioContext ? ctx.createMediaStreamDestination() : null;
    if (this.previewStream) second.connect(this.previewStream);
    this.routes = { split: [mono(this.limiterNode, 0, 1), mono(this.previewGain, 1, 1)], stereo: [stereo], second: [second] };

    this.ready = Promise.all(this.strips.map((strip, i) => new Promise<void>((done) => {
      strip.player.port.onmessage = (event: MessageEvent<DeckReport | { ready: true } | { pong: number } | { done: ArrayBuffer[] }>) => {
        if ('ready' in event.data) done();
        else if ('pong' in event.data) this.pong(event.data.pong);
        else if ('done' in event.data) this.memory.give(event.data.done);
        else this.reportListener(i as Player, event.data);
      };
    }))).then(() => undefined);
  }

  /** What the decks give back when a song leaves them. */
  readonly memory = new SongMemory();

  private pong(id: number): void {
    this.pongs.get(id)?.();
    this.pongs.delete(id);
  }

  /** Resolves when the audio thread has received everything sent so far and its reports have arrived here. */
  async flush(): Promise<void> {
    await Promise.all([...this.strips.map((s) => s.player), this.limiterNode].map((node) => new Promise<void>((done) => {
      const ping = ++this.pings;
      this.pongs.set(ping, done);
      node.port.postMessage({ ping });
    })));
  }

  now(): number { return this.ctx.currentTime; }

  send(player: Player, command: DeckAction & { at?: number; seq: number }): void {
    const { port } = this.strips[player]!.player;
    if (command.type !== 'load' && command.type !== 'swap') { port.postMessage(command); return; }
    // A song is about 90 MB. Sent as it is, the audio thread would have to copy it, which takes longer than one buffer of
    // sound and can leave a hole when both decks load at once. So the copy is made here and only changes hands there.
    const parts = command.owned ? command.parts : this.memory.copy(command.parts);
    port.postMessage({ ...command, parts }, buffersOf(parts));
  }

  /** The copy for the audio thread made ahead of time, so that putting a song on a deck takes no time at all. */
  ahead(parts: AudioPart[]): Promise<AudioPart[]> { return this.memory.copySlowly(parts); }

  onReport(listener: (player: Player, report: DeckReport) => void): void { this.reportListener = listener; }
  onMeter(listener: (reading: MeterReading) => void): void { this.meterListener = listener; }
  strip(player: Player, settings: StripSettings): void { this.strips[player]!.apply(settings); }

  master(level: number, preview: number, mode: OutputMode): void {
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(level, t, SMOOTH);
    this.previewGain.gain.setTargetAtTime(preview, t, SMOOTH);
    const levels = { split: mode === 'split' ? 1 : 0, stereo: mode === 'split' ? 0 : 1, second: mode === 'two' ? 1 : 0 };
    for (const key of ['split', 'stereo', 'second'] as const) {
      for (const node of this.routes[key]) node.gain.setTargetAtTime(levels[key], t, 0.01);
    }
  }

  limiter(on: boolean): void { this.limiterNode.port.postMessage(on); }

  setSample(slot: number, buffer: AudioBuffer | null): void { this.slots[slot] = buffer; }

  sample(slot: number, gain: number, at?: number): void {
    const buffer = this.slots[slot];
    if (!buffer) return;
    this.stopSample(slot);
    const source = new AudioBufferSourceNode(this.ctx, { buffer });
    const level = new GainNode(this.ctx, { gain });
    source.connect(level).connect(this.samplerBus);
    source.start(at ?? 0);
    source.onended = () => { if (this.playing.get(slot)?.source === source) this.playing.delete(slot); };
    this.playing.set(slot, { source, gain: level });
  }

  stopSample(slot: number): void {
    const voice = this.playing.get(slot);
    if (!voice) return;
    const t = this.ctx.currentTime;
    voice.gain.gain.setTargetAtTime(0, t, 0.004);
    voice.source.stop(t + 0.04);
    this.playing.delete(slot);
  }

  click(at: number, accent: boolean, loud = false): void {
    const tone = new OscillatorNode(this.ctx, { frequency: accent ? 1760 : 1175 });
    const shape = new GainNode(this.ctx, { gain: 0 });
    shape.gain.setValueAtTime(0, at);
    shape.gain.linearRampToValueAtTime(accent ? 0.9 : 0.55, at + 0.001);
    shape.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
    tone.connect(shape).connect(loud ? this.ctx.destination : this.clickBus);
    tone.start(at);
    tone.stop(at + 0.06);
  }

  /** The calibration click has to reach both ears whatever the output mode is. */
  clickLoud(at: number): void {
    const tone = new OscillatorNode(this.ctx, { frequency: 1500 });
    const shape = new GainNode(this.ctx, { gain: 0 });
    shape.gain.setValueAtTime(0, at);
    shape.gain.linearRampToValueAtTime(0.6, at + 0.001);
    shape.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
    tone.connect(shape).connect(this.ctx.destination);
    tone.start(at);
    tone.stop(at + 0.08);
  }

  startRecording(sink: RecorderSink): void {
    this.sink = sink;
    this.recorder.port.postMessage('start');
  }

  stopRecording(): void { this.recorder.port.postMessage('stop'); }

  /** Opens the microphone into the room, or closes it with null. */
  microphone(stream: MediaStream | null, level: number): void {
    if (!(this.ctx instanceof AudioContext)) return;
    if (stream && this.micSource?.mediaStream !== stream) {
      this.micSource?.disconnect();
      this.micSource = this.ctx.createMediaStreamSource(stream);
      this.micSource.connect(this.micBus);
    }
    if (!stream) { this.micSource?.disconnect(); this.micSource = null; }
    this.micBus.gain.setTargetAtTime(stream ? level : 0, this.ctx.currentTime, 0.01);
  }
}
