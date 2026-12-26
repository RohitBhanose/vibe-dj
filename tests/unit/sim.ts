import { Engine } from '@/audio/engine';
import { SimBackend } from '@/audio/sim';
import { simpleGrid } from '@/shared/music';
import type { BeatsPerBar, Track, TrackAudio } from '@/shared/types';

export function makeTrack(id: string, bpm: number, options: { first?: number; duration?: number; loudness?: number; beatsPerBar?: BeatsPerBar; stems?: boolean } = {}): { track: Track; audio: TrackAudio } {
  const { first = 0.2, duration = 180, loudness = -14, beatsPerBar = 4, stems = true } = options;
  const track: Track = {
    id, title: id, artist: 'Test', genre: 'Test', source: `practice:${id}`, duration, gridChecked: true, cue: null,
    analysis: { grid: simpleGrid(bpm, first, beatsPerBar), drifts: false, key: '8A', loudness, lufs: loudness, peak: 0.5 },
    hotCues: Array.from({ length: 8 }, () => null), savedLoops: Array.from({ length: 8 }, () => null),
    energy: null, tags: [], hasCover: false, missing: false, addedAt: 0,
  };
  const part = (stem: 'vocal' | 'drums' | 'bass' | 'melody'): TrackAudio['parts'][number] => ({ stem, channels: [new Float32Array(0)] });
  const audio: TrackAudio = {
    sampleRate: 44100, length: Math.round(duration * 44100), stemQuality: stems ? 'true' : null,
    parts: stems ? [part('vocal'), part('drums'), part('bass'), part('melody')] : [{ stem: 'mix', channels: [new Float32Array(0)] }],
  };
  return { track, audio };
}

export function makeDesk(bpmA = 120, bpmB = 126): { engine: Engine; sim: SimBackend; run: (seconds: number) => void } {
  const sim = new SimBackend();
  const engine = new Engine(sim);
  const a = makeTrack('a', bpmA);
  const b = makeTrack('b', bpmB, { first: 0.33 });
  engine.load(0, a.track, a.audio);
  engine.load(1, b.track, b.audio);
  const run = (seconds: number): void => {
    for (let left = seconds; left > 1e-9; left -= 0.01) { sim.advance(Math.min(0.01, left)); engine.tick(); }
  };
  return { engine, sim, run };
}
