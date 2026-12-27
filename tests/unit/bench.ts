import { Engine } from '@/audio/engine';
import { SimBackend } from '@/audio/sim';
import { Controls } from '@/desk/controls';
import { Desk } from '@/desk/desk';
import { Library, practiceTrack } from '@/desk/library';
import { outline } from '@/pack/compose';
import { SONGS } from '@/pack/songs';
import { DEFAULT_SETTINGS, NEW_PROGRESS, type BootData, type VibeApi, type VibeBridge } from '@/shared/model';
import { STEMS, type Track, type TrackAudio } from '@/shared/types';

/** A database that remembers what it was told and answers with nothing. */
export function fakeBridge(calls: [string, unknown[]][] = []): VibeBridge {
  return {
    call: ((name: keyof VibeApi, ...args: unknown[]) => { calls.push([name, args]); return Promise.resolve(null); }) as VibeBridge['call'],
    onStems: () => () => undefined,
    pathOf: () => '',
  };
}

/** The practice tracks with the analysis they really get, without composing the sound. */
export function practiceTracks(): Track[] {
  return SONGS.map((song) => {
    const { grid } = outline(song);
    const loudness = -14 - song.quieter;
    return { ...practiceTrack(song.slug), analysis: { grid, drifts: false, key: '8A', loudness, lufs: loudness, peak: 0.62 * 10 ** (-song.quieter / 20) } };
  });
}

export const silentAudio = (track: Track, stems = true): TrackAudio => ({
  sampleRate: 44100, length: Math.round(track.duration * 44100), stemQuality: stems ? 'true' : null,
  parts: stems ? STEMS.map((stem) => ({ stem, channels: [new Float32Array(0)] })) : [{ stem: 'mix', channels: [new Float32Array(0)] }],
});

export function makeBench(extra: Track[] = []): { engine: Engine; sim: SimBackend; desk: Desk; controls: Controls; library: Library; calls: [string, unknown[]][]; run: (seconds: number) => void; load: (deck: 0 | 1, id: string) => Promise<boolean> } {
  const sim = new SimBackend();
  const engine = new Engine(sim);
  const calls: [string, unknown[]][] = [];
  const boot: BootData = { tracks: [...practiceTracks(), ...extra], lists: [], settings: DEFAULT_SETTINGS, progress: NEW_PROGRESS, recordings: [], recovered: null, version: '1', testing: true };
  const library = new Library(fakeBridge(calls), null as never, boot);
  engine.on('load', ({ deck, track }) => sim.setPeak(deck, track.analysis?.peak ?? 0));
  const desk = new Desk(engine, library, { load: (track) => Promise.resolve({ audio: silentAudio(track) }) });
  desk.showAll();
  const run = (seconds: number): void => { for (let left = seconds; left > 1e-9; left -= 0.01) { sim.advance(Math.min(0.01, left)); desk.tick(); } };
  const load = async (deck: 0 | 1, id: string): Promise<boolean> => desk.load(deck, id, { force: true });
  return { engine, sim, desk, controls: new Controls(desk), library, calls, run, load };
}
