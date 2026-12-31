import { EMPTY_PLAN, type Plan } from '@/desk/plan';
import type { FactsAnswer, Playlist, Step, Wanted } from '@/pairs/types';
import type { CrossfaderCurve, OutputMode, Skill, Stars, StemName, StemQuality, Technique, Track, Waveform } from './types';

/** A list the player fills by hand, or a filter folder that fills itself from a rule. */
export interface TrackList { id: string; name: string; kind: 'list' | 'filter'; trackIds: string[]; rule: string }

export interface PadSetup { label: string; script: string }

export interface MidiBinding { control: string; kind: 'knob' | 'jog' | 'button'; status: number; data: number }
export interface MidiProfile { device: string; bindings: MidiBinding[] }

export interface Settings {
  output: OutputMode;
  mainDevice: string;
  previewDevice: string;
  curve: CrossfaderCurve;
  limiter: boolean;
  openAll: boolean;
  masterLevel: number;
  previewLevel: number;
  stemCacheGb: number;
  /** Own shortcuts: key combination such as Alt+KeyQ to a command. Empty text switches a default off. */
  keys: Record<string, string>;
  customPads: PadSetup[];
  midi: MidiProfile[];
  /** Median tap offset in ms per output device. */
  latency: Record<string, number>;
  samples: (string | null)[];
  /** The songs of the player's next night, in order. */
  plan: Plan;
  /** Drills and lists use the player's own songs as soon as there are enough of them. */
  ownSongs: boolean;
  /** What the player put on the decks for the drills, and the list the drills take songs from. */
  deckSongs: DeckSongs;
  songsFrom: string | null;
  /** The player's own key for reading YouTube playlists. It is only ever sent to Google. */
  youtubeKey: string;
}
export type DeckSongs = [string | null, string | null];

export const DEFAULT_SETTINGS: Settings = {
  output: 'split', mainDevice: '', previewDevice: '', curve: 'smooth', limiter: false, openAll: false, masterLevel: 0.5, previewLevel: 0.8,
  stemCacheGb: 20, keys: {}, customPads: [], midi: [], latency: {}, samples: Array.from({ length: 8 }, () => null), plan: EMPTY_PLAN, ownSongs: true, deckSongs: [null, null], songsFrom: null, youtubeKey: '',
};

export interface DrillRecord { stars: Stars; tries: number; lastPlayed: number }
export interface GigRecord { passed: boolean; score: number; recordingId: string | null; at: number }

export interface Progress {
  drills: Record<string, DrillRecord>;
  gigs: Record<string, GigRecord>;
  skills: Record<Skill, number | null>;
  /** Days with a finished session, as 2026-01-31. */
  sessions: string[];
  /** Venues whose lights have already been switched on in front of the player. */
  lit: number[];
  graduated: boolean;
}

export const NEW_PROGRESS: Progress = {
  drills: {}, gigs: {}, sessions: [], lit: [], graduated: false,
  skills: { beatmatch: null, tempo: null, phrasing: null, bass: null, loudness: null, flow: null },
};

export type MomentKind = 'good' | 'bad' | 'info';
export interface Moment { time: number; kind: MomentKind; title: string; detail: string }
/** What a deck was doing, for the replay timeline. Times are seconds from the start of the recording. */
export interface DeckSpan { deck: 0 | 1; title: string; from: number; to: number; bpm: number }
export interface TransitionNote { from: number; to: number; technique: Technique; score: number; sync: boolean; sentence: string }
export interface Timeline { spans: DeckSpan[]; moments: Moment[]; transitions: TransitionNote[]; barSeconds: number }

export interface Recording {
  id: string;
  name: string;
  gig: string | null;
  createdAt: number;
  duration: number;
  timeline: Timeline;
}

export interface ImportResult { path: string; track: Track | null; error: string | null }

export type StemEngine = { kind: 'gpu' | 'cpu'; device: string } | { kind: 'rough'; reason: string };
/** Which tracks have stems on disk, and what makes them. */
export interface StemStatus { engine: StemEngine; cacheBytes: number; ready: Record<string, StemQuality> }
export interface StemProgress { trackId: string; progress: number; note: string }

export interface BootData {
  tracks: Track[];
  lists: TrackList[];
  settings: Settings;
  progress: Progress;
  recordings: Recording[];
  /** A sentence for the player when the database was damaged and had to be restored. */
  recovered: string | null;
  version: string;
  testing: boolean;
}

/** Every call the page can make. The main process implements exactly this and nothing else. */
export interface VibeApi {
  boot(): Promise<BootData>;
  saveTracks(tracks: Track[]): Promise<void>;
  removeTracks(ids: string[]): Promise<void>;
  saveWaveform(id: string, waveform: Waveform): Promise<void>;
  loadWaveform(id: string): Promise<Waveform | null>;
  saveLists(lists: TrackList[]): Promise<void>;
  saveSettings(settings: Settings): Promise<void>;
  saveProgress(progress: Progress): Promise<void>;
  pickFiles(): Promise<string[]>;
  pickFolder(): Promise<string[]>;
  /** The songs in the Music folder of Windows. */
  musicFolder(): Promise<string[]>;
  /** The songs inside folders the player dropped. Files stay as they are. */
  unfold(paths: string[]): Promise<string[]>;
  /** Which of these files are not there any more. */
  gone(paths: string[]): Promise<string[]>;
  /** Songs whose files are gone, looked for by name in the music folder, the downloads and beside the other songs. */
  findMoved(ids: string[]): Promise<{ id: string; source: string }[]>;
  importFiles(paths: string[]): Promise<ImportResult[]>;
  relocate(id: string): Promise<Track | null>;
  startRecording(name: string, gig: string | null): Promise<string>;
  appendRecording(id: string, pcm: Uint8Array): Promise<void>;
  finishRecording(id: string, timeline: Timeline): Promise<Recording>;
  deleteRecording(id: string): Promise<void>;
  exportRecording(id: string, format: 'wav' | 'mp3'): Promise<string | null>;
  pickSample(): Promise<string | null>;
  stemStatus(): Promise<StemStatus>;
  /** Separate decoded 16-bit stereo audio. Resolves when the parts are on disk, rejects with a sentence for the player. */
  separate(id: string, pcm: Uint8Array): Promise<void>;
  cancelSeparation(): Promise<void>;
  pauseSeparation(paused: boolean): Promise<void>;
  storeRoughStems(id: string, stems: Record<StemName, Uint8Array>): Promise<void>;
  clearStems(): Promise<void>;
  saveBackup(): Promise<string | null>;
  /** Null when the player picked nothing, false when the file is not a backup. */
  restoreBackup(): Promise<boolean | null>;
  resetProgress(): Promise<void>;
  showDataFolder(): Promise<void>;
  /** The songs of a playlist behind a link. Goes online. */
  readPlaylist(link: string): Promise<Playlist>;
  /** What is known about songs. Goes online with their names, unless it was asked before. `first` starts a new search. */
  songFacts(songs: Wanted[], step: Step, first: boolean): Promise<FactsAnswer>;
  /** Opens the page of Google where a key is made, in the player's browser. */
  openKeyPage(): Promise<void>;
}

export const API_NAMES = [
  'boot', 'saveTracks', 'removeTracks', 'saveWaveform', 'loadWaveform', 'saveLists', 'saveSettings', 'saveProgress', 'pickFiles', 'pickFolder', 'musicFolder', 'unfold', 'gone', 'findMoved',
  'importFiles', 'relocate', 'startRecording', 'appendRecording', 'finishRecording', 'deleteRecording', 'exportRecording', 'pickSample',
  'stemStatus', 'separate', 'cancelSeparation', 'pauseSeparation', 'storeRoughStems', 'clearStems', 'saveBackup', 'restoreBackup', 'resetProgress', 'showDataFolder',
  'readPlaylist', 'songFacts', 'openKeyPage',
] as const satisfies readonly (keyof VibeApi)[];

export interface VibeBridge {
  call<K extends keyof VibeApi>(name: K, ...args: Parameters<VibeApi[K]>): ReturnType<VibeApi[K]>;
  onStems(listener: (progress: StemProgress) => void): () => void;
  pathOf(file: File): string;
}
