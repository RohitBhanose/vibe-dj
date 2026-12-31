export type DeckId = 0 | 1;
export const DECKS: readonly DeckId[] = [0, 1];
export const other = (deck: DeckId): DeckId => (deck === 0 ? 1 : 0);

export type StemName = 'vocal' | 'drums' | 'bass' | 'melody';
export const STEMS: readonly StemName[] = ['vocal', 'drums', 'bass', 'melody'];
/** The drums come apart once more: the kick, and everything above it. */
export type DrumName = 'kick' | 'hihat';
export const DRUMS: readonly DrumName[] = ['kick', 'hihat'];
export type PartName = StemName | DrumName;

export type BeatsPerBar = 3 | 4 | 6 | 7;

/** Beat `beat` of the track sounds at `time` seconds. Beat 0 is a bar start. */
export interface GridAnchor { beat: number; time: number; /** The song was cut here, or its beat changes: this is the first beat of something new. */ cut?: true }

/**
 * Between two anchors the tempo is whatever makes the beats fit.
 * Before the first anchor and after the last one it is `bpm`.
 */
export interface Grid { bpm: number; beatsPerBar: BeatsPerBar; anchors: GridAnchor[] }

export interface HotCue { time: number; label?: string }
export interface SavedLoop { start: number; beats: number; label?: string }

export interface Analysis {
  grid: Grid;
  drifts: boolean;
  /** Whether the beat could be heard clearly. Songs measured by an older version of the app do not have it. */
  sure?: boolean;
  /** Which version of the beat finder measured it. */
  version?: number;
  /** Camelot key such as 8A, information only. */
  key: string;
  /** RMS of the loudest half of 0.4 s blocks, in dBFS. */
  loudness: number;
  lufs: number;
  /** Highest absolute sample value, linear. */
  peak: number;
}

/** Low, mid and high energy per step of 128 samples, 0 to 255, interleaved. */
export interface Waveform { step: number; sampleRate: number; bands: Uint8Array }

export interface Track {
  id: string;
  title: string;
  artist: string;
  genre: string;
  /** `practice:<slug>` for generated tracks, otherwise an absolute file path. */
  source: string;
  duration: number;
  analysis: Analysis | null;
  gridChecked: boolean;
  cue: number | null;
  hotCues: (HotCue | null)[];
  savedLoops: (SavedLoop | null)[];
  energy: number | null;
  tags: string[];
  hasCover: boolean;
  missing: boolean;
  addedAt: number;
}

export type StemQuality = 'true' | 'separated' | 'rough';

/** 32-bit float, or 16-bit integers to halve the memory that stems need. */
export type Samples = Float32Array | Int16Array;

/** One part of a track, mono or stereo. The parts of a track always add up to the whole track. */
export interface AudioPart { stem: StemName | 'mix'; channels: Samples[] }

export interface TrackAudio {
  sampleRate: number;
  /** Length in samples. */
  length: number;
  parts: AudioPart[];
  stemQuality: StemQuality | null;
}

export type EffectName = 'echo' | 'reverb' | 'flanger' | 'cut';
export const EFFECTS: readonly EffectName[] = ['echo', 'reverb', 'flanger', 'cut'];

export type OutputMode = 'split' | 'speakers' | 'two';
export type CrossfaderCurve = 'smooth' | 'scratch';

export type Skill = 'beatmatch' | 'tempo' | 'phrasing' | 'bass' | 'loudness' | 'flow';
export const SKILLS: readonly Skill[] = ['beatmatch', 'tempo', 'phrasing', 'bass', 'loudness', 'flow'];

export type Technique =
  | 'blend' | 'bass swap' | 'cut' | 'echo out' | 'filter fade'
  | 'loop out' | 'backspin' | 'stem swap' | 'tempo ride';

export type Stars = 0 | 1 | 2 | 3;
export type StarLevel = 1 | 2 | 3;
