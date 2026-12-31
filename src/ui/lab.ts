/** Test page. Renders the real engine and the real audio graph offline and measures the result. */
import { Engine } from '@/audio/engine';
import { AudioGraph } from '@/audio/graph';
import { beatAt, simpleGrid, timeAt, wrap } from '@/shared/music';
import { STEMS, type Track, type TrackAudio } from '@/shared/types';

const SR = 44100;
type Side = 'left' | 'right' | 'both';

function track(id: string, bpm: number, first: number, duration: number, loudness = -12): Track {
  return {
    id, title: id, artist: '', genre: '', source: `lab:${id}`, duration, gridChecked: true, cue: null,
    analysis: { grid: simpleGrid(bpm, first), drifts: false, key: '8A', loudness, lufs: loudness, peak: 0.8 },
    hotCues: Array.from({ length: 8 }, () => null), savedLoops: Array.from({ length: 8 }, () => null),
    energy: null, tags: [], hasCover: false, missing: false, addedAt: 0,
  };
}

/** Smooth 1 ms pulses exactly on every beat. The middle of the pulse is the beat. */
function clicks(bpm: number, first: number, seconds: number, side: Side = 'both'): TrackAudio {
  const length = Math.round(seconds * SR);
  const data = new Float32Array(length);
  for (let beat = 0; ; beat++) {
    const centre = (first + (beat * 60) / bpm) * SR;
    if (centre > length) break;
    for (let i = Math.max(0, Math.floor(centre - 200)); i < Math.min(length, centre + 200); i++) data[i]! += 0.7 * Math.exp(-(((i - centre) / 22) ** 2));
  }
  const silent = new Float32Array(length);
  return { sampleRate: SR, length, stemQuality: null, parts: [{ stem: 'mix', channels: [side === 'right' ? silent : data, side === 'left' ? silent : data] }] };
}

function tone(frequency: number, seconds: number, amplitude = 0.5): TrackAudio {
  const data = Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => amplitude * Math.sin((2 * Math.PI * frequency * i) / SR));
  return { sampleRate: SR, length: data.length, stemQuality: null, parts: [{ stem: 'mix', channels: [data] }] };
}

function stemTones(seconds: number): TrackAudio {
  const make = (f: number): Float32Array => tone(f, seconds, 0.12).parts[0]!.channels[0] as Float32Array;
  return { sampleRate: SR, length: Math.round(seconds * SR), stemQuality: 'true', parts: STEMS.map((stem, i) => ({ stem, channels: [make(45 * (i + 1))] })) };
}

function noise(seconds: number, amplitude = 0.3): TrackAudio {
  let seed = 42;
  const data = Float32Array.from({ length: Math.round(seconds * SR) }, () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return amplitude * (seed / 2147483648 - 1);
  });
  return { sampleRate: SR, length: data.length, stemQuality: null, parts: [{ stem: 'mix', channels: [data] }] };
}

type Action = [time: number, run: (engine: Engine, graph: AudioGraph) => void];
interface Rendered { left: Float32Array; right: Float32Array; engine: Engine }
/** Filters and the look-ahead of the limiter delay everything by the same 3.2 ms. Both decks share it, so it cancels out. */
const MIXER_DELAY = 0.00316;

async function render(seconds: number, setup: (engine: Engine, graph: AudioGraph) => void, actions: Action[] = []): Promise<Rendered> {
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: Math.round(seconds * SR), sampleRate: SR });
  const graph = await AudioGraph.create(ctx);
  const engine = new Engine(graph);
  engine.setOutput('speakers');
  engine.setMaster(0.5);
  setup(engine, graph);
  await graph.flush();
  for (const [time, run] of actions) {
    void ctx.suspend(time).then(async () => {
      await graph.flush();
      run(engine, graph);
      await graph.flush();
      await ctx.resume();
    });
  }
  const buffer = await ctx.startRendering();
  // The audio thread is gone now. Its last reports are already queued here, so one trip round the event loop collects them.
  await new Promise((done) => { setTimeout(done, 20); });
  return { left: buffer.getChannelData(0), right: buffer.getChannelData(1), engine };
}

/** Times in seconds of the pulses in a channel, to a fraction of a sample. */
function pulses(data: Float32Array, from = 0, threshold = 0.15): number[] {
  const found: number[] = [];
  for (let i = Math.max(2, Math.round(from * SR)); i < data.length - 2; i++) {
    const y = data[i]!;
    if (y < threshold || y < data[i - 1]! || y <= data[i + 1]!) continue;
    let best = i;
    for (let k = i; k < Math.min(data.length - 2, i + 300); k++) if (data[k]! > data[best]!) best = k;
    const [a, b, c] = [data[best - 1]!, data[best]!, data[best + 1]!];
    found.push((best + (0.5 * (a - c)) / (a - 2 * b + c || 1)) / SR);
    i = best + 2000;
  }
  return found;
}

const rms = (data: Float32Array, from: number, to: number): number => {
  let sum = 0;
  const a = Math.round(from * SR);
  const b = Math.min(data.length, Math.round(to * SR));
  for (let i = a; i < b; i++) sum += data[i]! ** 2;
  return Math.sqrt(sum / Math.max(1, b - a));
};
const db = (x: number): number => 20 * Math.log10(Math.max(1e-9, x));

/** Level in dB of one frequency, by correlation over a window. */
function levelAt(data: Float32Array, frequency: number, from: number, to: number): number {
  let re = 0, im = 0, weight = 0;
  const a = Math.round(from * SR);
  const n = Math.round((to - from) * SR);
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    const phase = (2 * Math.PI * frequency * i) / SR;
    re += w * data[a + i]! * Math.cos(phase);
    im += w * data[a + i]! * Math.sin(phase);
    weight += w;
  }
  return db((2 * Math.hypot(re, im)) / weight);
}

const largestStep = (data: Float32Array): { size: number; at: number } => {
  let size = 0, at = 0;
  for (let i = 1; i < data.length; i++) {
    const d = Math.abs(data[i]! - data[i - 1]!);
    if (d > size) { size = d; at = i / SR; }
  }
  return { size, at };
};

const offsets = (a: number[], b: number[]): number[] =>
  a.map((t) => b.reduce((best, u) => (Math.abs(u - t) < Math.abs(best) ? u - t : best), 9) * 1000).filter((d) => Math.abs(d) < 200);

const maxAbs = (values: number[]): number => values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

const scenarios = {
  /** Two click tracks at different tempos, second one started with Sync. */
  async sync({ bpmA = 100, bpmB = 107, seconds = 20, keyLock = false } = {}) {
    const { left, right, engine } = await render(seconds, (e) => {
      e.load(0, track('a', bpmA, 0.31, seconds + 5), clicks(bpmA, 0.31, seconds + 5, 'left'));
      e.load(1, track('b', bpmB, 0.12, (seconds + 5) * 1.3), clicks(bpmB, 0.12, (seconds + 5) * 1.3, 'right'));
      e.setKeyLock(0, false);
      e.setKeyLock(1, keyLock);
      e.play(0);
    }, [[3.217, (e) => { e.setSync(1, true); e.play(1); }]]);
    const all = offsets(pulses(right, 3.6), pulses(left, 3));
    return { compared: all.length, worstMs: maxAbs(all), lastMs: all.at(-1), idealMs: engine.beatOffsetMs(1), meanMs: all.reduce((s, v) => s + v, 0) / all.length };
  },

  /** Sync pressed while both already play, out of phase. */
  async syncWhilePlaying() {
    const { left, right } = await render(14, (e) => {
      e.load(0, track('a', 120, 0.2, 30), clicks(120, 0.2, 30, 'left'));
      e.load(1, track('b', 126, 0.4, 30), clicks(126, 0.4, 30, 'right'));
      for (const d of [0, 1] as const) { e.setKeyLock(d, false); e.play(d); }
    }, [[4.4, (e) => e.setSync(1, true)]]);
    return { worstMs: maxAbs(offsets(pulses(right, 4.7), pulses(left, 4.5))) };
  },

  /** A one-beat loop has to keep time for 200 repeats. */
  async longLoop({ bpm = 128, repeats = 200 } = {}) {
    const beat = 60 / bpm;
    const seconds = 3 + repeats * beat;
    const { left } = await render(seconds, (e) => {
      e.load(0, track('a', bpm, 0.25, 40), clicks(bpm, 0.25, 40));
      e.play(0);
    }, [[1.0, (e) => e.loop(0, 1)]]);
    const found = pulses(left, 0.1);
    const errors = found.map((t) => wrap(t - found[0]!, beat) * 1000);
    return { heard: found.length, expected: Math.floor((seconds - found[0]!) / beat), worstMs: maxAbs(errors) };
  },

  /** Key lock: pitch from a steady tone, timing from clicks. */
  async keyLock({ percent = 8 } = {}) {
    const rate = 1 + percent / 100;
    const [pitched, timed] = await Promise.all([
      render(8, (e) => { e.load(0, track('a', 120, 0, 20), tone(440, 20)); e.setPitchRange(0, 16); e.setPitch(0, percent); e.play(0); }),
      render(12, (e) => { e.load(0, track('a', 120, 0.3, 30), clicks(120, 0.3, 30)); e.setCue(0, 0); e.setPitchRange(0, 16); e.setPitch(0, percent); e.play(0); }),
    ]);
    let first = -1, last = 0, cycles = -1;
    for (let i = SR; i < 7 * SR; i++) {
      const a = pitched.left[i - 1]!, b = pitched.left[i]!;
      if (a < 0 && b >= 0) { const t = i - 1 + a / (a - b); if (first < 0) first = t; last = t; cycles++; }
    }
    const cents = 1200 * Math.log2((cycles * SR) / (last - first) / 440);
    const end = timed.engine.position(0, 12);
    const beats = pulses(timed.left, 1, 0.08).filter((t) => t < 11.5);
    const errors = beats.map((t) => { const beat = (end - (12 - (t - MIXER_DELAY)) * rate - 0.3) / 0.5; return ((beat - Math.round(beat)) * 0.5 * 1000) / rate; });
    return { cents, beats: beats.length, worstMs: maxAbs(errors), meanMs: errors.reduce((s, v) => s + v, 0) / errors.length };
  },

  /** Every kind of jump on a smooth tone. A click would be a large step from one sample to the next. */
  async noClicks({ keyLock = false } = {}) {
    const actions: Action[] = [];
    let t = 0.5;
    const names: string[] = [];
    const add = (name: string, run: (e: Engine) => void, gap = 0.237): void => { actions.push([t, run]); names.push(`${t.toFixed(3)} ${name}`); t += gap; };
    add('play', (e) => e.play(0));
    if (keyLock) add('tempo', (e) => e.setPitch(0, 5), 0.6);
    add('pause', (e) => e.pause(0)); add('play', (e) => e.play(0));
    add('cue while playing', (e) => e.cueDown(0)); add('cue held', (e) => e.cueDown(0)); add('cue released', (e) => e.cueUp(0));
    add('play', (e) => e.play(0), 0.9);
    add('stop', (e) => e.stop(0)); add('play', (e) => e.play(0), 0.71);
    add('loop', (e) => e.loop(0, 1), 1.3); add('halve', (e) => e.resizeLoop(0, 0.5), 0.6); add('halve', (e) => e.resizeLoop(0, 0.5), 0.6);
    add('double', (e) => e.resizeLoop(0, 2), 0.6); add('loop off', (e) => e.loopOff(0));
    add('set hot cue', (e) => e.hotCueDown(0, 0), 0.6); add('hot cue', (e) => e.hotCueDown(0, 0), 0.4);
    add('beatjump', (e) => e.beatjump(0, 4)); add('beatjump back', (e) => e.beatjump(0, -2));
    add('roll', (e) => e.rollDown(0, 0.25), 0.5); add('roll off', (e) => e.rollUp(0));
    add('mute vocal', (e) => e.setStem(0, 'vocal', false)); add('mute bass', (e) => e.setStem(0, 'bass', false));
    add('kick out', (e) => e.setDrum(0, 'kick', false)); add('kick back', (e) => e.setDrum(0, 'kick', true)); add('hi-hat out', (e) => e.setDrum(0, 'hihat', false)); add('hi-hat back', (e) => e.setDrum(0, 'hihat', true));
    add('acapella', (e) => e.onlyStem(0, 'vocal')); add('all of it', (e) => e.onlyStem(0, 'vocal')); add('instrumental', (e) => e.instrumental(0)); add('only kick', (e) => e.onlyStem(0, 'kick'));
    add('new stems', (e) => e.upgrade(0, stemTones(40))); add('everything', (e) => { for (const s of STEMS) e.setStem(0, s, true); });
    add('vocal back', (e) => e.setStem(0, 'vocal', true)); add('bass back', (e) => e.setStem(0, 'bass', true));
    add('seek', (e) => e.seek(0, 7.123)); add('key lock', (e) => e.setKeyLock(0, !keyLock)); add('key lock back', (e) => e.setKeyLock(0, keyLock));
    add('scratch', (e) => e.scratch(0, -2)); add('scratch forward', (e) => e.scratch(0, 3)); add('scratch hold', (e) => e.scratch(0, 0)); add('let go', (e) => e.scratchEnd(0));
    add('slice', (e) => e.sliceDown(0, 3), 0.4); add('slice off', (e) => e.rollUp(0));
    add('nudge', (e) => e.nudge(0, 1)); add('nudge off', (e) => e.nudge(0, 0));
    add('brake', (e) => e.brake(0), 1.2); add('play', (e) => e.play(0)); add('backspin', (e) => e.backspin(0), 1.4);
    const { left, engine } = await render(t + 0.3, (e) => { e.load(0, track('a', 120, 0, 40), stemTones(40)); }, actions);
    const step = largestStep(left);
    const before = names.filter((n) => Number(n.split(' ')[0]) <= step.at).slice(-2);
    return { ...step, events: names.length, near: before, stopped: !engine.decks[0].playing, sounded: rms(left, 1, t) };
  },

  /** Level at a set of frequencies for given knob positions, relative to everything flat. */
  async response({ knobs = {} as Partial<Record<'gain' | 'high' | 'mid' | 'low' | 'filter', number>>, frequencies = [60, 1000, 8000] } = {}) {
    const audio: TrackAudio = { sampleRate: SR, length: SR * 4, stemQuality: null, parts: [{ stem: 'mix', channels: [new Float32Array(SR * 4)] }] };
    const data = audio.parts[0]!.channels[0]!;
    for (const f of frequencies) for (let i = 0; i < data.length; i++) data[i]! += (0.6 / frequencies.length) * Math.sin((2 * Math.PI * f * i) / SR + f);
    const { left } = await render(3, (e) => {
      e.load(0, track('a', 120, 0, 4), audio);
      for (const [knob, value] of Object.entries(knobs)) e.setKnob(0, knob as 'low', value);
      e.play(0);
    });
    const reference = db((0.6 / frequencies.length) * 10 ** (-2 / 20));
    return Object.fromEntries(frequencies.map((f) => [f, levelAt(left, f, 1, 2.8) - reference]));
  },

  /** Roll and scratch with slip: afterwards the track is where it would have been. */
  async slip() {
    const { left, engine } = await render(9, (e) => {
      e.load(0, track('a', 120, 0.25, 30), clicks(120, 0.25, 30));
      e.setSlip(0, true);
      e.play(0);
    }, [
      [2.1, (e) => e.rollDown(0, 0.25)], [2.93, (e) => e.rollUp(0)],
      [4.03, (e) => e.scratch(0, -1.5)], [4.61, (e) => e.scratchEnd(0)],
    ]);
    const start = pulses(left, 0, 0.15)[0]!;
    const after = pulses(left, 5, 0.15).map((t) => wrap(t - start, 0.5) * 1000);
    return { beats: after.length, worstMs: maxAbs(after), positionErrorMs: (engine.position(0, 9) - (timeAt(simpleGrid(120, 0.25), 0) + 9 - start)) * 1000 };
  },

  /** Echo or reverb keeps ringing after the fader is shut. */
  async tail({ effect = 'echo' as 'echo' | 'reverb' | 'none' } = {}) {
    const { left } = await render(7, (e) => {
      e.load(0, track('a', 120, 0, 20), noise(20));
      if (effect !== 'none') e.setEffect(0, { name: effect, on: true, amount: 0.8, length: effect === 'echo' ? 0.75 : 0.9 });
      e.play(0);
    }, [[2, (e) => e.setVolume(0, 0)]]);
    return { before: db(rms(left, 1, 1.9)), after: db(rms(left, 2.1, 2.8)), end: db(rms(left, 6.5, 7)) };
  },

  async echoOut() {
    const { left, engine } = await render(8, (e) => { e.load(0, track('a', 120, 0, 20), noise(20)); e.play(0); }, [
      [2, (e) => e.echoOut(0)], [5.5, (e) => e.tick()],
    ]);
    return { before: db(rms(left, 1, 1.9)), after: db(rms(left, 2.1, 2.7)), end: db(rms(left, 7, 8)), stopped: !engine.decks[0].playing };
  },

  /** The Cut effect opens and closes with the beat of the track. */
  async gate() {
    const { left } = await render(5, (e) => {
      e.load(0, track('a', 120, 0, 20), noise(20));
      e.setEffect(0, { name: 'cut', on: true, amount: 1, length: 1 });
      e.play(0);
    });
    const start = 0.012;
    return { open: db(rms(left, start + 2.05, start + 2.2)), shut: db(rms(left, start + 2.3, start + 2.45)) };
  },

  async flanger() {
    const spectrum = async (on: boolean): Promise<number[]> => {
      const { left } = await render(3, (e) => { e.load(0, track('a', 120, 0, 20), noise(20)); if (on) e.setEffect(0, { name: 'flanger', on: true, amount: 1, length: 1 }); e.play(0); });
      return Array.from({ length: 40 }, (_, i) => levelAt(left, 400 + i * 97, 1.5, 1.7));
    };
    const [dry, wet] = await Promise.all([spectrum(false), spectrum(true)]);
    return { change: Math.max(...dry.map((d, i) => Math.abs(d - wet[i]!))) };
  },

  /** What each ear gets: deck A plays in the room, deck B only in the preview. */
  async output({ mode = 'split' as 'split' | 'speakers' | 'two' } = {}) {
    const { left, right } = await render(3, (e) => {
      e.setOutput(mode);
      e.load(0, track('a', 120, 0, 20), tone(300, 20));
      e.load(1, track('b', 120, 0, 20), tone(1100, 20));
      e.setCrossfader(0);
      e.setPfl(1, true);
      e.play(0); e.play(1);
    });
    return {
      roomLeft: levelAt(left, 300, 1, 2.9), roomRight: levelAt(right, 300, 1, 2.9),
      previewLeft: levelAt(left, 1100, 1, 2.9), previewRight: levelAt(right, 1100, 1, 2.9),
    };
  },

  async clipping({ limiter = false } = {}) {
    const { left, engine } = await render(5, (e, graph) => {
      graph.limiter(limiter);
      for (const d of [0, 1] as const) { e.load(d, track(`t${d}`, 120, 0, 20), tone(200 + d * 37, 20, 0.9)); e.setKnob(d, 'gain', 0.7); e.play(d); }
    });
    return { clips: engine.clips, peak: left.reduce((m, v) => Math.max(m, Math.abs(v)), 0) };
  },

  async headroom() {
    const { left, engine } = await render(2, (e) => { e.load(0, track('a', 120, 0, 20), tone(200, 20, 1)); e.play(0); });
    return { peakDb: db(left.reduce((m, v) => Math.max(m, Math.abs(v)), 0)), clips: engine.clips };
  },

  /** The sandbox: the room hears the first deck only, the mix is tried in the preview ear. */
  async sandbox() {
    const { left, right, engine } = await render(9, (e) => {
      e.setOutput('split');
      e.load(0, track('a', 120, 0, 30), tone(300, 30));
      e.load(1, track('b', 120, 0, 30), tone(1100, 30));
      e.setCrossfader(0);
      e.play(0);
    }, [
      [2, (e) => { e.enterSandbox(); }], [2.5, (e) => { e.play(1); e.setCrossfader(1); }], [5, (e) => e.leaveSandbox()],
    ]);
    return {
      roomDuring: levelAt(left, 300, 3, 4.8), newInRoom: levelAt(left, 1100, 3, 4.8), newInPreview: levelAt(right, 1100, 3, 4.8),
      roomAfter: levelAt(left, 300, 6, 8.8), crossfader: engine.crossfader, position: engine.position(0, 9), step: largestStep(left),
    };
  },

  /** Beat phase from the grid must agree with where the beat is heard. */
  async gridAgreesWithSound() {
    const grid = simpleGrid(98, 0.4);
    const { left, engine } = await render(6, (e) => { e.load(0, track('a', 98, 0.4, 20), clicks(98, 0.4, 20)); e.play(0); });
    const errors = pulses(left, 1).map((t) => wrap(beatAt(grid, engine.position(0, 6) - (6 - (t - MIXER_DELAY))), 1) * (60000 / 98));
    return { worstMs: maxAbs(errors) };
  },
};

export type Scenarios = typeof scenarios;
declare global {
  interface Window { lab: Scenarios }
}
window.lab = scenarios;
document.body.dataset.ready = 'yes';
