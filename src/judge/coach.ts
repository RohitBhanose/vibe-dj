import type { Gear } from '@/desk/gear';
import { JUDGE } from '@/shared/tuning';
import { SKILLS, type Skill, type Technique } from '@/shared/types';
import type { Transition } from './judge';

export const SKILL_NAMES: Record<Skill, string> = {
  beatmatch: 'Beatmatching', tempo: 'Tempo', phrasing: 'Phrasing', bass: 'Bass control', loudness: 'Loudness', flow: 'Flow',
};
export const TECHNIQUE_NAMES: Record<Technique, string> = {
  blend: 'Blend', 'bass swap': 'Bass swap', cut: 'Cut', 'echo out': 'Echo out', 'filter fade': 'Filter fade', 'loop out': 'Loop out', backspin: 'Backspin', 'stem swap': 'Stem swap', 'tempo ride': 'Tempo ride',
};

type Say = (v: { n: string; m: string; name: string }) => string;
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const beatsText = (n: number): string => { const r = n < 3 ? Math.round(n * 2) / 2 : Math.round(n); return r === 0.5 ? 'half a beat' : r === 1 ? '1 beat' : `${r} beats`; };

/** Every sentence says what happened, what it sounded like and what to do next time. {n} is always a measured number. */
export const PROBLEMS: Record<string, Say[]> = {
  'beatmatch early': [
    ({ n }) => `The new song ran ${n} ahead, so every kick hit twice. Nudge it back a touch before you open the fader.`,
    ({ n }) => `The kicks came apart by ${n}, with the new song in front. Lean on Nudge back until two kicks sound like one.`,
    ({ n }) => `You could hear the new song pulling ahead by ${n}, like two tabla players who do not agree. Hold it back a little next time.`,
    ({ n }) => `The new song was early by ${n} and the beat galloped. Listen for the double hit, then slow it for a moment.`,
    ({ n }) => `By ${n} the new song was in front, which smears the drums. One short nudge back would have closed it.`,
  ],
  'beatmatch late': [
    ({ n }) => `The new song came in ${n} late, so the kicks doubled. Nudge it forward a touch.`,
    ({ n }) => `The new song dragged ${n} behind and the drums flammed. Push it forward until the two kicks melt together.`,
    ({ n }) => `Your new song sat ${n} behind the matra, and the groove limped. A short nudge forward fixes that.`,
    ({ n }) => `The beats were ${n} apart with the new song trailing. Give it a small push before the fader goes up.`,
    ({ n }) => `At ${n} late, the snares echoed each other. Match the kicks in your preview ear first, then bring it in.`,
  ],
  'tempo faster': [
    ({ n }) => `The new song ran ${n} faster, so the beats slid apart during the mix. Bring its tempo down before you blend.`,
    ({ n }) => `A tempo gap of ${n} made the new song creep ahead. Set the tempo slider first, then the beat.`,
    ({ n }) => `The new song was ${n} too quick, and you had to keep holding it back. Move its tempo slider up a little to slow it.`,
    ({ n }) => `With the new song ${n} faster, no nudge lasts long. Match the tempo until the beats stay together on their own.`,
  ],
  'tempo slower': [
    ({ n }) => `The new song ran ${n} slower and fell behind bar by bar. Bring its tempo up before you blend.`,
    ({ n }) => `A tempo gap of ${n} made the new song drag. Pull its tempo slider down a little to speed it up.`,
    ({ n }) => `The new song was ${n} too slow, so the kicks drifted apart. Match the tempo first and the nudges get easy.`,
    ({ n }) => `At ${n} slower, the new song kept slipping back. When you nudge the same way twice, it is the tempo that is wrong.`,
  ],
  /** Before the player has a tempo slider and nudge buttons, Sync is the way. */
  'beatmatch by sync': [
    ({ n }) => `The kicks were ${n} apart, so every beat hit twice. Switch Sync on before you press Play, and they fall together.`,
    ({ n }) => `The two beats missed each other by ${n}. Sync lines them up when it is on before the new song starts.`,
    ({ n }) => `At ${n} apart the drums stumbled. Look at Sync on the new deck first, then start it on the one.`,
    ({ n }) => `By ${n} the kicks came one after the other instead of together. With Sync on, the beat is taken care of.`,
  ],
  'tempo by sync': [
    ({ n }) => `The two tempos were ${n} apart, so the beats slid away from each other. Switch Sync on before you blend.`,
    ({ n }) => `With a tempo gap of ${n} no start is good enough for long. Sync takes the tempo of the old song over for you.`,
    ({ n }) => `The new song ran at its own speed, ${n} away from the old one. Press Sync on its deck before you start it.`,
    ({ n }) => `A difference of ${n} in tempo pulled the kicks apart bar by bar. Sync closes it before anybody hears it.`,
  ],
  'phrasing early': [
    ({ n }) => `The new song started ${n} too soon, so its phrases turn before the old ones do. Wait for beat 1 of the next eight bars.`,
    ({ n }) => `You came in ${n} before the phrase line, and the two songs breathe in different places. Count the last bar out loud: 1, 2, 3, 4.`,
    ({ n }) => `The new song is ${n} ahead in its phrase, so its drop will land over the old song's middle. Press Play when the phrase lamp starts again.`,
    ({ n }) => `By ${n} you beat the phrase line. A phrase is a full cycle coming home, so let it reach the sam before you start.`,
  ],
  'phrasing late': [
    ({ n }) => `The new song started ${n} after the phrase line, so its changes come late over the old song. Be ready one bar before.`,
    ({ n }) => `You missed the phrase line by ${n}, and the songs turn at different moments. Rest your finger on Play during the last bar.`,
    ({ n }) => `The new song is ${n} behind in its phrase, so the energy rises twice. Start it exactly when the eight lamps begin again.`,
    ({ n }) => `At ${n} past the line, the phrases no longer come home together. If you miss one, wait for the next. It is never far.`,
  ],
  bass: [
    ({ n }) => `Both basslines played together for ${n}, and the low end turned to mud. Turn one Low knob down before the other comes up.`,
    ({ n }) => `For ${n} there were two basses in the room, which boom and blur. Bring the new song in with its Low knob at zero.`,
    ({ n }) => `Two basslines ran over each other for ${n}. Swap them on a bar line: one down, one up, in the same beat.`,
    ({ n }) => `The bass was doubled for ${n}, so the kicks lost their punch. Only one song may own the low end at a time.`,
  ],
  'loudness louder': [
    ({ n }) => `The new song was ${n} louder, so it jumped out of the speakers. Turn its Gain down until both meters stand level.`,
    ({ n }) => `The room got ${n} louder when the new song arrived. Check the two meters before you open the fader.`,
    ({ n }) => `At ${n} above the old song, the new one swallowed it. Take the Gain knob down a little before the mix.`,
    ({ n }) => `The step up was ${n}, and people hear that as a mistake. Match the levels with Gain, not with the fader.`,
  ],
  'loudness quieter': [
    ({ n }) => `The new song was ${n} quieter, so the energy sagged. Turn its Gain up until both meters stand level.`,
    ({ n }) => `The room dropped by ${n} when the new song took over. Raise its Gain before you bring it in.`,
    ({ n }) => `At ${n} below the old song, the new one sounded far away. Lift the Gain knob and watch the meters meet.`,
    ({ n }) => `The new song arrived ${n} too soft, and the floor felt it. Set the Gain in your preview ear first.`,
    ({ n }) => `With ${n} less, the new song came in like a whisper. Turn its Gain up while you wait for the phrase.`,
  ],
  flow: [
    ({ n }) => `The room was silent for ${n}. Start the new song before the old one goes.`,
    ({ n }) => `There were ${n} with no music, and that is when people walk to the bar. Have the next song playing before you let go.`,
    ({ n }) => `The sound stopped for ${n}. Open the new fader first, then close the old one.`,
    ({ n }) => `A hole of ${n} broke the dance. If time runs out, loop the old song and take a breath.`,
    ({ n }) => `For ${n} nobody heard anything. Load the next song early, so that it is ready before the old one runs out.`,
  ],
  abandoned: [
    ({ n }) => `You opened the new song ${n} and took it back again. Decide in your preview ear, then commit.`,
    ({ n }) => `The new song came and left ${n} before it stayed, and the room lost the thread. Line it up unheard first.`,
    ({ n }) => `A mix was started and dropped ${n}. If it goes wrong, finish it fast rather than backing out.`,
    ({ n }) => `The crowd heard the new song arrive and vanish ${n}. Check the beat with PFL so the first try can be the only one.`,
    ({ n }) => `The crossfader went over and came back ${n}. Wait for the phrase line, and then go all the way.`,
    ({ n }) => `The new song looked in ${n} and left again. Once it is in the room, let it stay.`,
  ],
  bars: [
    ({ n, m }) => `One song counts ${n} to the bar and the other ${m}, so their beats can only trip over each other. Cut or echo out between them.`,
    ({ n, m }) => `A bar of ${n} against a bar of ${m} never comes home together. Leave with an echo out and start the new song clean.`,
    ({ n, m }) => `These two walk in different taals, ${n} and ${m}. A quick cut on the sam works, a long blend does not.`,
    ({ n, m }) => `With ${n} beats in one bar and ${m} in the other, blending sounds like stumbling. Let one finish before the other speaks.`,
  ],
};

export const PRAISE: Record<string, Say[]> = {
  beatmatch: [
    ({ n }) => `The beats sat ${n} apart. The kicks sounded like one drum.`,
    ({ n }) => `Only ${n} between the two beats. That is tight.`,
    ({ n }) => `You held both songs within ${n}. Nobody could hear the join.`,
    ({ n }) => `${n} apart, all the way through. Your ear is working.`,
  ],
  phrasing: [
    ({ n }) => `The new song came in ${n} from the phrase line, so both songs turned together.`,
    ({ n }) => `You started ${n} from the line. The phrases came home as one.`,
    ({ n }) => `${n} from the phrase line. The new song felt like the next verse of the old one.`,
    ({ n }) => `Right on the phrase, ${n} off. That is the hardest habit to learn, and it is there.`,
  ],
  bass: [
    ({ n }) => `The two basslines met for only ${n}. The low end stayed clean.`,
    ({ n }) => `Just ${n} with two basses. The kick kept its punch.`,
    ({ n }) => `The bass changed hands in ${n}. Clean work.`,
    ({ n }) => `Only ${n} of shared bass. The floor never lost its footing.`,
  ],
  loudness: [
    ({ n }) => `The two songs were ${n} apart in level. Nobody reached for the volume.`,
    ({ n }) => `The levels matched to ${n}. The change was in the music, not in the loudness.`,
    ({ n }) => `Only ${n} between them. The room stayed at one level.`,
    ({ n }) => `Level matched within ${n}. That is how a set sounds like one piece.`,
  ],
  'bass swap': [
    ({ n }) => `Bass swap landed ${n} from the one. The new song took over the floor in a single step.`,
    ({ n }) => `The basslines traded places ${n} from the bar line. Clean swap.`,
    ({ n }) => `Your bass swap was ${n} off the one. You could feel the ground change.`,
    ({ n }) => `One bass out, the other in, ${n} from the sam. That is the move most club mixes are built on.`,
  ],
  technique: [
    ({ name, n }) => `${name} done, with ${n} of overlap and no hole in the sound.`,
    ({ name }) => `${name} read clearly from the floor, and the beat never stopped.`,
    ({ name, n }) => `That was a clear ${name.toLowerCase()}, ${n} from start to finish.`,
    ({ name }) => `${name}: the old song left on purpose, and the new one was already there.`,
  ],
};

const ms = (v: number): string => `${Math.max(1, Math.round(Math.abs(v)))} ms`;
const db = (v: number): string => `${Math.abs(v).toFixed(1)} dB`;

/** What has to be on the desk before a sentence may speak of it. */
const SPEAKS_OF: [RegExp, Gear][] = [[/nudge/i, 'nudge'], [/tempo slider/i, 'pitch'], [/preview ear|PFL/, 'pfl'], [/Gain/, 'gain'], [/Low knob/, 'low'], [/\bloop\b/, 'loop']];

/** Turns the weakest measure of a mix into one sentence, or praises the best one when nothing was weak. */
export class Coach {
  private readonly used = new Map<string, number>();

  constructor(private readonly can: (gear: Gear) => boolean = () => true) {}

  private say(kind: 'problem' | 'praise', key: string, values: { n: string; m?: string; name?: string }): string {
    const all = (kind === 'problem' ? PROBLEMS : PRAISE)[key]!.map((form) => form({ m: '', name: '', ...values }));
    const known = all.filter((text) => SPEAKS_OF.every(([word, gear]) => !word.test(text) || this.can(gear)));
    const list = known.length > 0 ? known : all;
    const at = this.used.get(key) ?? 0;
    this.used.set(key, at + 1);
    return list[at % list.length]!;
  }

  sentence(t: Transition): string {
    const m = t.measures;
    if (m.bars && m.bars[0] !== m.bars[1] && m.overlapBeats > 4) return this.say('problem', 'bars', { n: String(m.bars[0]), m: String(m.bars[1]) });
    const ranked = SKILLS.filter((s) => t.scores[s] !== null).sort((a, b) => t.scores[a]! - t.scores[b]!);
    const worst = ranked[0];
    if (worst === undefined || t.scores[worst]! >= 85) return this.praise(t);
    switch (worst) {
      case 'beatmatch': return !this.can('nudge') ? this.say('problem', 'beatmatch by sync', { n: ms(m.offsetMs!) }) : this.say('problem', m.signedMs! >= 0 ? 'beatmatch early' : 'beatmatch late', { n: ms(m.offsetMs!) });
      case 'tempo': return !this.can('pitch') ? this.say('problem', 'tempo by sync', { n: `${(Math.abs(m.tempoGap!) * 100).toFixed(1)}%` }) : this.say('problem', m.tempoGap! > 0 ? 'tempo faster' : 'tempo slower', { n: `${(Math.abs(m.tempoGap!) * 100).toFixed(1)}%` });
      case 'phrasing': return this.say('problem', m.phraseBeats! > 0 ? 'phrasing early' : 'phrasing late', { n: beatsText(Math.abs(m.phraseBeats!)) });
      case 'bass': return this.say('problem', 'bass', { n: plural(Math.round(m.bassBeats!), 'beat') });
      case 'loudness': return this.say('problem', m.loudnessDb! > 0 ? 'loudness louder' : 'loudness quieter', { n: db(m.loudnessDb!) });
      default: return m.silence > JUDGE.gapSeconds ? this.say('problem', 'flow', { n: `${m.silence.toFixed(1)} seconds` })
        : this.say('problem', 'abandoned', { n: m.abandoned === 1 ? 'once' : m.abandoned === 2 ? 'twice' : `${m.abandoned} times` });
    }
  }

  private praise(t: Transition): string {
    const m = t.measures;
    if (t.technique === 'bass swap' && m.swapBeats !== null) return this.say('praise', 'bass swap', { n: beatsText(Math.max(0.5, m.swapBeats)).replace('half a beat', 'less than half a beat') });
    if (t.technique !== 'blend') return this.say('praise', 'technique', { name: TECHNIQUE_NAMES[t.technique], n: m.overlapBeats < 1 ? 'less than a beat' : beatsText(m.overlapBeats) });
    // With Sync on, the beatmatching was not the player's. Praise what was.
    const options: [Skill, string][] = [];
    if (t.scores.beatmatch !== null && !t.sync) options.push(['beatmatch', ms(m.offsetMs!)]);
    if (t.scores.phrasing !== null) options.push(['phrasing', Math.abs(m.phraseBeats!) < 0.06 ? 'less than a tenth of a beat' : `${Math.abs(m.phraseBeats!).toFixed(1)} of a beat`]);
    if (t.scores.bass !== null && m.overlapBeats > 6) options.push(['bass', m.bassBeats! < 0.5 ? 'less than a beat' : beatsText(m.bassBeats!)]);
    if (t.scores.loudness !== null) options.push(['loudness', db(m.loudnessDb!)]);
    const fresh = options.sort((a, b) => (this.used.get(a[0]) ?? 0) - (this.used.get(b[0]) ?? 0))[0];
    return fresh ? this.say('praise', fresh[0], { n: fresh[1] }) : this.say('praise', 'technique', { name: TECHNIQUE_NAMES[t.technique], n: beatsText(m.overlapBeats) });
  }
}
