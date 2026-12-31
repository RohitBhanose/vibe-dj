/** A song as a playlist names it. Only this ever leaves the computer, and only when the player asks for pairs. */
export interface Wanted {
  title: string;
  artist: string;
  seconds: number | null;
  /** Its number at Apple Music or Spotify, when the playlist tells it. */
  apple?: string;
  spotify?: string;
  /** The player's file already says what kind of music it is, so nobody has to be asked. */
  tagged?: boolean;
}

/** How a song feels, four numbers from 0 to 1, and how much of it has no singer. */
export interface Vibe { energy: number; acoustic: number; dance: number; mood: number; instrumental: number }

export interface Sound { bpm: number; key: string | null; vibe: Vibe }

/** What the song services know. Null means that they do not know the song, undefined that nobody could be asked. */
export interface Facts {
  genres?: string[] | null | undefined;
  sound?: Sound | null | undefined;
  /** The names behind a Spotify link, which has none itself, or the artist of a song that was pasted without one. */
  title?: string | undefined;
  artist?: string | undefined;
}

/** What is asked for: names behind numbers, genres, tempo with key and mood in large batches, or the same song by song for the rest. */
export type Step = 'names' | 'genres' | 'sound' | 'search';

export type Playlist = { name: string; songs: Wanted[]; /** How many the playlist has, when not all could be read. */ of: number | null; /** The service shows no more songs than these, and does not say whether there are more. */ full?: boolean } | { error: string };
export interface FactsAnswer { facts: Facts[]; /** Which services do not answer just now. */ down: ('genres' | 'sound')[] }

export type LinkKind = 'youtube' | 'apple' | 'spotify' | 'other';
