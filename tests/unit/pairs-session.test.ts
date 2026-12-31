import { describe, expect, test } from 'vitest';
import type { Library } from '@/desk/library';
import { Pairs } from '@/pairs/session';
import type { Facts, FactsAnswer, Step, Wanted } from '@/pairs/types';
import type { VibeBridge } from '@/shared/model';
import type { Track } from '@/shared/types';
import { makeTrack } from './sim';

const sound = (bpm: number, energy = 0.7): NonNullable<Facts['sound']> => ({ bpm, key: '8A', vibe: { energy, acoustic: 0.1, dance: 0.8, mood: 0.5, instrumental: 0 } });
const own = (id: string, title: string, artist: string, genre: string, bpm: number): Track => ({ ...makeTrack(id, bpm).track, source: `C:/music/${id}.mp3`, title, artist, genre });
type Reply = (songs: Wanted[], step: Step) => FactsAnswer | Promise<FactsAnswer>;
function make(tracks: Track[], reply: Reply): { pairs: Pairs; asked: [Step, Wanted[]][] } {
  const asked: [Step, Wanted[]][] = [];
  const library = { tracks: new Map(tracks.map((t) => [t.id, t])), lists: [], view: () => tracks } as unknown as Library;
  const bridge = { call: async (_name: string, songs: Wanted[], step: Step) => { asked.push([step, structuredClone(songs)]); return reply(songs, step); } } as unknown as VibeBridge;
  return { pairs: new Pairs(bridge, library, () => false), asked };
}
const text = 'Night Bus - Asha Rao\nDev Kale - Copper Sky';

describe('a search for pairs', () => {
  test('songs written either way round are found among the files, and what was measured there counts', async () => {
    const { pairs } = make([own('a', 'Night Bus', 'Asha Rao', '', 100)], (songs, step) => ({ down: [], facts: songs.map((s): Facts => (step === 'genres' ? { genres: ['Hip-Hop/Rap'], ...(s.title === 'Asha Rao' ? { title: 'Night Bus', artist: 'Asha Rao' } : {}) } : { sound: sound(120) })) }));
    await pairs.find({ kind: 'pasted', text });
    expect(pairs.songs.map((s) => [s.title, s.artist, s.file, Math.round(s.bpm!), s.told])).toEqual([['Night Bus', 'Asha Rao', 'a', 100, false], ['Copper Sky', 'Dev Kale', null, 120, true]]);
  });
  test('a file that says its genre is not asked about', async () => {
    const { pairs, asked } = make([own('a', 'Night Bus', 'Asha Rao', 'Hip-Hop', 100), own('b', 'Copper Sky', 'Dev Kale', 'Rap', 102)], (songs) => ({ down: [], facts: songs.map(() => ({ sound: sound(90) })) }));
    await pairs.find({ kind: 'mine', list: null });
    expect(asked.filter(([step]) => step === 'genres').flatMap(([, songs]) => songs).every((s) => s.tagged)).toBe(true);
    expect(pairs.pairs.map((p) => p.kind).sort()).toEqual(['mashup', 'mix']);
  });
  test('without the internet the own songs are still compared by genre, tempo and key, and the page says what is missing', async () => {
    const { pairs } = make([own('a', 'Night Bus', 'Asha Rao', 'Hip-Hop', 100), own('b', 'Copper Sky', 'Dev Kale', 'Rap', 102), own('c', 'Raag Yaman', 'Somebody', 'Hindustani Classical', 101)], () => { throw new Error('offline'); });
    await pairs.find({ kind: 'mine', list: null });
    expect(pairs.pairs.filter((p) => p.kind === 'mix').map((p) => [p.a.title, p.b.title])).toEqual([['Night Bus', 'Copper Sky']]);
    expect(pairs.pairs[0]!.why[0]).toBe('both hip-hop, mood not known');
    expect(pairs.notes.join(' ')).toContain('does not answer');
    expect(pairs.busy).toBeNull();
  });
  test('a message about the text goes away when the text changes', async () => {
    const { pairs } = make([], () => ({ down: [], facts: [] }));
    await pairs.find({ kind: 'pasted', text: '' });
    expect(pairs.problem).toBe('Paste a link or some songs first.');
    pairs.set({ kind: 'mashup' });
    expect(pairs.problem).not.toBeNull();
    pairs.set({ text });
    expect(pairs.problem).toBeNull();
  });
  test('Stop, and a new search, end the one before', async () => {
    const waiting: (() => void)[] = [];
    const { pairs } = make([], (songs) => new Promise((done) => { waiting.push(() => done({ down: [], facts: songs.map(() => ({ genres: ['Pop'] })) })); }));
    const running = pairs.find({ kind: 'pasted', text });
    await new Promise((r) => { setTimeout(r, 5); });
    pairs.stop();
    // Genres and tempos are asked for at the same time.
    expect(waiting).toHaveLength(2);
    for (const release of waiting) release();
    await running;
    expect(pairs.busy).toBeNull();
    expect(pairs.songs.every((s) => s.kind === null)).toBe(true);
  });
});
