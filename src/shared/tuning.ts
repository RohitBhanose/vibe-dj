/** Every threshold in one place. A changed number is logged in DECISIONS.md. */

/** Memory of songs that left the decks and wait for the next ones: two channels of four stems, how much too large a piece may be,
 * and how many samples are copied before the desk gets a turn, about 2 ms of work. */
export const SONG_MEMORY = { pieces: 8, waste: 2, step: 2_000_000 } as const;

export const AUDIO = {
  sampleRate: 44100,
  /** Fade for the material that is leaving on any jump, stop or loop wrap. */
  fadeOutMs: 5,
  /** Fade for the material that arrives, short so that a kick on the cue point keeps its punch. */
  fadeInMs: 2,
  scratchSmoothMs: 4,
  stemSmoothMs: 10,
  /** Where the kick ends and the rest of the drums begins, in Hz. A snare starts at about 180. */
  kickSplit: 150,
  /** A backspin lasts two beats, within these limits. */
  backspinSeconds: 1.1,
  backspinLongest: 1.5,
  backspinSpeed: 3.2,
  brakeSeconds: 0.9,
  keyLockBypass: 0.0004,
  reportMs: 10,
  /** Lead given to scheduled starts so that they land on an exact sample. */
  startLead: 0.012,
  nudgeBend: 0.03,
  minLoopBeats: 1 / 32,
  maxLoopBeats: 64,
} as const;

export const DESK = {
  /** The desk may never stand still for longer than this, whatever is pressed. */
  standstillMs: 250,
} as const;

export const JUDGE = {
  rateHz: 40,
  audibleLevel: 0.06,
  transitionEndSeconds: 0.3,
  gapSeconds: 0.25,
  effectTailSeconds: 3,
  /** Both decks open for less than this is a cut passing through the middle, not a blend. */
  sweepSeconds: 0.35,
  beatmatch: { perfectMs: 8, zeroMs: 53 },
  tempo: { perfect: 0.0005, zero: 0.01 },
  phrasing: { exactBeats: 0.5, half: 80, quarter: 60, bar: 40 },
  bass: { perfectBeats: 2, zeroBeats: 16, openGain: 0.5 },
  loudness: { perfectDb: 2, zeroDb: 9 },
  flow: { zeroSeconds: 2, abandonedPenalty: 50, abandonedBeats: 8 },
  jump: { tempoGap: 0.06, overlapBeats: 4 },
  skillWeight: 0.25,
} as const;

export const TECHNIQUE = {
  bassSwap: { tradeBeats: 2, minOverlapBeats: 4, barLineBeats: 1 },
  cut: { maxOverlapBeats: 1 },
  echoOut: { maxOverlapBeats: 4 },
  filterFade: { minBeats: 4, closedAmount: 0.6 },
  loopOut: { maxLoopBeats: 8, minRepeats: 2 },
  backspin: { withinSeconds: 1.6 },
  stemSwap: { minOverlapBeats: 4 },
  tempoRide: { minChange: 0.03, minBeats: 16, maxStepPerBeat: 0.004 },
} as const;

export const MIX = {
  /** Scores from which a transition is marked green or red in the replay. */
  goodScore: 80,
  badScore: 50,
  /** A song counts as played once the room has heard it this long. */
  trackSeconds: 20,
  mashupBeats: 16,
  mashupMs: 45,
  /** Clips within this many seconds are one and the same mistake. */
  clipBurst: 8,
} as const;

export const GIG = {
  /** The floor is empty after this much silence, and the night is over. */
  emptySeconds: 30,
  /** A blend that is still running at closing time may finish. */
  overtimeSeconds: 60,
  /** Seconds between two surprises in Gig 4. */
  faultPause: [240, 480],
} as const;

export const PREP = {
  /** How close a repaired beatgrid has to be. */
  gridBpm: 0.3,
  gridMs: 25,
} as const;

export const SAVES = {
  /** 12.1: what is left of the song, and how much silence may follow it. */
  secondsLeft: 10,
  gapSeconds: 0.5,
  /** 12.2: points for beatmatching in the dark. */
  darkPoints: 60,
  planSongs: 8,
  /** 12.4: seconds of peace between two faults. */
  faultPause: [5, 9],
} as const;

export const CHAOS = {
  /** Time to put a fault right. */
  bars: 8,
  /** Seconds of peace between two faults, at least and at most. */
  pause: [25, 60],
  /** Percent of tempo from where it was that counts as put back. */
  tempoBack: 0.6,
} as const;

/** "Watch me": seconds until the drill comes back when the hands are finished without a result, or have not moved. */
export const DEMO = { settle: 8, stuck: 90 } as const;

/** Beatgrids of songs from files, in seconds. */
export const BEAT = {
  /** Beats this close to a steady line are steady. Smaller than anybody hears. */
  same: 0.012,
  /** A steady line has to catch this share of the hits that beats laid one by one catch. */
  steady: 0.93,
  /** This close to a whole number of beats a minute, the whole number is tried first. */
  whole: 0.07,
  /** The off-beat has to look this much more like a beat before it is taken for one. */
  offBeat: 1.15,
  /** A snare tells where the bar is when it is this much stronger than what falls on the other beats. */
  snare: 1.25,
  /** Two snares in a bar are about equally loud. */
  pair: 0.6,
  /** How much stronger the snare has to be on one side of the beat before a cut, and on the other side after it, for a cut of half a beat. */
  turn: 1.5,
  /** On songs played by hand, how far a beat may lie from the grid before it gets a pin. */
  pin: 0.009,
  /** How far the beat has to stand out before it is trusted, where 1 is chance: when the tempo is steady, and when it seems to move. Music without a beat reaches 4.6, but never with a steady tempo. */
  sure: 3, sureMoving: 6,
  /** Goes up when the beat finder gets better. Songs measured by an older one are then listened to again. */
  version: 2,
} as const;

/** "Beat off?": how many taps it takes, and how close to them the tempo has to be that the app then finds. */
export const FIX = { taps: 8, near: 0.06 } as const;

/** Sync between two decks. */
export const SYNC = {
  /** Most that a deck is slowed or sped up to pull its beat back, as a share. */
  pull: 0.03,
  /** Beats two songs may lie apart after a cut before one of them jumps back into step. */
  jump: 0.04,
  /** When the beat of a song changes, Sync follows a new tempo up to this share away. Beyond that the other song would sound wrong. */
  follow: 0.12,
  /** Percent of change from which on Sync warns that the song will sound strange. */
  strange: 12,
} as const;

/** The player's own songs in the drills. */

export const OWN = {
  /** With this many usable songs the practice songs leave the lists. Two decks need two. */
  enough: 2,
  /** A drill needs this many beats: the first drop, some room after it, and the end that is looped. */
  beats: 256,
  slowest: 60,
  fastest: 180,
  /** How far two tempos may lie apart: when the player's hand has to match them, in a mix, and when they only follow each other. */
  byHand: 0.04, mix: 0.06, apart: 0.12,
  /** A song with this many others near its tempo can lead a drill. */
  company: 3,
  /** RMS of a practice song. While the desk has no Gain yet, the player's songs are brought to it. */
  loudness: -14,
  /** Its highest peak. */
  peak: 0.62,
  /** The most, in dB, that a drill turns everything down so that a quiet song of the player's can be brought up to the others. */
  headroom: 8,
  /** How many songs the card of a drill takes apart at once. Not every song has a voice, and two of them have to suit each other. */
  split: 4,
} as const;

/** Which songs of a playlist go together. */
export const PAIR = {
  /** The most two tempos may lie apart, as a share: for a mix, and for a voice over another song. */
  mix: 0.08, mashup: 0.06,
  /** How well two keys have to suit each other for a mashup, 0 to 1. */
  key: 0.8,
  /** From here on two songs feel alike, 0 to 1. */
  vibe: 0.6,
  /** Two songs that sound less alike than this are kept apart, also when they are of one genre: a love song and a party song. */
  alike: 0.6,
  /** Two genres this far apart are never put together, whatever tempo and key say. */
  never: 0.15,
  /** Two sounds this far apart, on the scale of the four numbers in `vibe.ts`, have nothing in common. */
  spread: 0.5,
  /** How much each thing counts. The vibe counts most, because a wrong one cannot be repaired with a slider. */
  mixWeights: { vibe: 0.55, tempo: 0.3, key: 0.15 },
  mashupWeights: { vibe: 0.4, tempo: 0.25, key: 0.35 },
  /** From here on a pair is called great. */
  great: 0.82,
  /** The most pairs shown at once, and the most with the same song among them. */
  shown: 60, each: 4,
  /** Seconds two lengths may lie apart when they are the same recording. */
  length: 8,
} as const;

/** Asking the song services. */
export const LOOKUP = {
  /** The most songs read from one playlist. */
  songs: 500,
  /** Spotify shows no more songs of a playlist than this on its page for other websites. */
  spotify: 100,
  /** Songs asked for in one go, for each step. The page shows what is known after each. */
  chunk: { names: 40, genres: 5, numbered: 100, sound: 20, search: 4 },
  /** Apple allows about 20 searches a minute. The first ones go at once. */
  searches: 18, searchEveryMs: 3100,
  /** MusicBrainz answers ten songs at once and wants a second between two questions. It is often busy for a moment. */
  codes: 10, codesEveryMs: 1200, tries: 5,
  timeoutMs: 25_000,
  /** After this many unanswered questions in a row a service counts as down until the next press. */
  giveUp: 4,
  /** A song nobody knew is asked for again after this many days. */
  retryDays: 30,
} as const;
