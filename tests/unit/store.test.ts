import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, test } from 'vitest';
import { importFile, namesFromFile } from '@/main/importer';
import { migrate, MIGRATIONS, Store } from '@/main/store';
import { NEW_PROGRESS } from '@/shared/model';
import { makeTrack } from './sim';

mkdirSync('.tmp', { recursive: true });
const root = mkdtempSync('.tmp/store-');
afterAll(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const folder = (): string => join(root, String(++n));

describe('storage', () => {
  test('E2 tracks, grids, cues, lists, settings and progress survive a restart', () => {
    const dir = folder();
    const a = new Store(dir);
    const { track } = makeTrack('one', 98.5);
    track.hotCues[2] = { time: 12.25, label: 'Drop' };
    track.savedLoops[0] = { start: 8, beats: 4 };
    track.cue = 1.5; track.tags = ['late']; track.energy = 4;
    a.saveTracks([track]);
    a.saveWaveform('one', { step: 128, sampleRate: 44100, bands: Uint8Array.from([1, 2, 3]) });
    a.saveLists([{ id: 'l', name: 'Friday', kind: 'list', trackIds: ['one'], rule: '' }]);
    a.saveSettings({ ...a.settings(), openAll: true, keys: { 'Alt+KeyQ': 'sync' } });
    a.saveProgress({ ...a.progress(), drills: { 'l1-play': { stars: 2, tries: 3, lastPlayed: 5 } } });
    a.close();
    const b = new Store(dir);
    expect(b.recovered).toBeNull();
    expect(b.tracks()).toEqual([track]);
    expect(b.waveform('one')!.bands).toEqual(Uint8Array.from([1, 2, 3]));
    expect(b.lists()[0]!.trackIds).toEqual(['one']);
    expect(b.settings().openAll).toBe(true);
    expect(b.progress().drills['l1-play']!.stars).toBe(2);
    b.close();
  });

  test('E2 a damaged database is replaced by the last backup, and he is told', async () => {
    const dir = folder();
    const a = new Store(dir);
    a.saveTracks([makeTrack('kept', 100).track]);
    await a.backup();
    a.close();
    writeFileSync(join(dir, 'vibe.db'), 'this is not a database, it only looks like a file'.repeat(200));
    const b = new Store(dir);
    expect(b.recovered).toContain('last backup was restored');
    expect(b.tracks().map((t) => t.id)).toEqual(['kept']);
    expect(readdirSync(join(dir, 'backup')).some((f) => f.startsWith('damaged-'))).toBe(true);
    b.close();
  });

  test('a damaged database without a backup starts fresh instead of failing', () => {
    const dir = folder();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'vibe.db'), Buffer.alloc(9000, 7));
    const store = new Store(dir);
    expect(store.recovered).toContain('started fresh');
    expect(store.progress()).toEqual(NEW_PROGRESS);
    store.close();
  });

  test('a backup can be restored, and a wrong file changes nothing', async () => {
    const dir = folder();
    const store = new Store(dir);
    store.saveTracks([makeTrack('old', 100).track]);
    const copy = join(dir, 'copy.db');
    await store.backup(copy);
    store.saveTracks([makeTrack('new', 100).track]);
    writeFileSync(join(dir, 'bad.db'), 'nonsense');
    expect(store.restore(join(dir, 'bad.db'))).toBe(false);
    expect(store.tracks()).toHaveLength(2);
    expect(store.restore(copy)).toBe(true);
    expect(store.tracks().map((t) => t.id)).toEqual(['old']);
    store.close();
  });

  test('a database from the first version is brought up to date without losing anything', () => {
    const dir = folder();
    mkdirSync(dir, { recursive: true });
    const old = new Database(join(dir, 'vibe.db'));
    migrate(old, 1);
    const { track } = makeTrack('veteran', 92);
    old.prepare('INSERT INTO tracks (id, source, data) VALUES (?, ?, ?)').run(track.id, track.source, JSON.stringify(track));
    expect(old.pragma('user_version', { simple: true })).toBe(1);
    old.close();
    const store = new Store(dir);
    expect(store.recovered).toBeNull();
    expect(store.tracks()).toEqual([track]);
    expect(store.recordings()).toEqual([]);
    store.close();
    const check = new Database(join(dir, 'vibe.db'));
    expect(check.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    check.close();
  });

  test('settings added in a later version get their default', () => {
    const dir = folder();
    const store = new Store(dir);
    store.saveSettings({ openAll: true } as never);
    expect(store.settings()).toMatchObject({ openAll: true, output: 'split', stemCacheGb: 20 });
    store.close();
  });
});

describe('B2 import messages', () => {
  test('empty, locked and unknown files each get a sentence that names the file', async () => {
    const dir = folder();
    const store = new Store(dir);
    const make = (name: string, data: Buffer): string => { const p = join(dir, name); writeFileSync(p, data); return p; };
    const cases: [string, RegExp][] = [
      [make('zero.mp3', Buffer.alloc(0)), /zero\.mp3 is empty or damaged/],
      [make('blank.wav', Buffer.alloc(9000)), /blank\.wav is empty or damaged/],
      [make('bought.m4p', Buffer.from('x')), /locked download/],
      [make('notes.txt', Buffer.from('x')), /not a type of music file/],
      [join(dir, 'gone.mp3'), /could not be opened/],
    ];
    for (const [path, message] of cases) {
      const r = await importFile(store, path);
      expect(r.track).toBeNull();
      expect(r.error).toMatch(message);
    }
    expect(store.tracks()).toHaveLength(0);
    store.close();
  });
  test('names come from the file when there are no tags', () => {
    expect(namesFromFile('C:/m/03 - Asha - Night Song.mp3')).toEqual({ artist: 'Asha', title: 'Night Song' });
    expect(namesFromFile('C:/m/just_a_title.flac')).toEqual({ artist: '', title: 'just a title' });
  });
});
