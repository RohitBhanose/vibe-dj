import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { DEFAULT_SETTINGS, NEW_PROGRESS, type Progress, type Recording, type Settings, type TrackList } from '@/shared/model';
import type { Facts } from '@/pairs/types';
import type { Track, Waveform } from '@/shared/types';

/** Each step takes the database from version n to n + 1. Never edit a step that has shipped, add a new one. */
export const MIGRATIONS: string[] = [
  `CREATE TABLE tracks (id TEXT PRIMARY KEY, source TEXT NOT NULL UNIQUE, data TEXT NOT NULL);
   CREATE TABLE waveforms (track_id TEXT PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE, step INTEGER NOT NULL, sample_rate INTEGER NOT NULL, bands BLOB NOT NULL);
   CREATE TABLE covers (track_id TEXT PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE, mime TEXT NOT NULL, data BLOB NOT NULL);
   CREATE TABLE lists (id TEXT PRIMARY KEY, position INTEGER NOT NULL, data TEXT NOT NULL);
   CREATE TABLE state (key TEXT PRIMARY KEY, data TEXT NOT NULL);`,
  `CREATE TABLE recordings (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, data TEXT NOT NULL);`,
  `CREATE TABLE facts (key TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL);`,
];

type Db = Database.Database;

export function migrate(db: Db, target = MIGRATIONS.length): void {
  for (let v = db.pragma('user_version', { simple: true }) as number; v < target; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

function openHealthy(file: string): Db {
  const db = new Database(file);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    if (db.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('The database failed its check.');
    migrate(db);
    db.prepare('SELECT count(*) FROM tracks').get();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

const removeWithLogs = (file: string): void => { for (const end of ['', '-wal', '-shm']) rmSync(file + end, { force: true }); };

/** Everything the app remembers. One file, checked at every start, with a backup copy beside it. */
export class Store {
  private db: Db;
  readonly recovered: string | null;
  readonly file: string;
  readonly backupFile: string;

  constructor(private readonly folder: string) {
    mkdirSync(join(folder, 'backup'), { recursive: true });
    this.file = join(folder, 'vibe.db');
    this.backupFile = join(folder, 'backup', 'vibe-backup.db');
    const opened = this.open();
    this.db = opened.db;
    this.recovered = opened.note;
  }

  private open(): { db: Db; note: string | null } {
    try {
      return { db: openHealthy(this.file), note: null };
    } catch {
      const damaged = join(this.folder, 'backup', `damaged-${Date.now()}.db`);
      if (existsSync(this.file)) renameSync(this.file, damaged);
      removeWithLogs(this.file);
      if (existsSync(this.backupFile)) {
        try {
          copyFileSync(this.backupFile, this.file);
          return { db: openHealthy(this.file), note: 'The file with your progress was damaged, so the last backup was restored. The damaged file is kept in the backup folder.' };
        } catch { removeWithLogs(this.file); }
      }
      return { db: openHealthy(this.file), note: 'The file with your progress was damaged and there was no backup to restore, so the app started fresh. The damaged file is kept in the backup folder.' };
    }
  }

  /** A consistent copy, written beside the old one first so that there is always one good backup. */
  async backup(to = this.backupFile): Promise<void> {
    const next = `${to}.new`;
    rmSync(next, { force: true });
    await this.db.backup(next);
    rmSync(to, { force: true });
    renameSync(next, to);
  }

  /** Replace everything with a backup the player picked. Returns false, and changes nothing, when the file is not a good one. */
  restore(from: string): boolean {
    const trial = join(this.folder, 'backup', 'trial.db');
    removeWithLogs(trial);
    try {
      copyFileSync(from, trial);
      openHealthy(trial).close();
    } catch {
      removeWithLogs(trial);
      return false;
    }
    this.db.close();
    removeWithLogs(this.file);
    renameSync(trial, this.file);
    removeWithLogs(trial);
    this.db = openHealthy(this.file);
    return true;
  }

  close(): void { this.db.close(); }

  tracks(): Track[] {
    return (this.db.prepare('SELECT data FROM tracks').all() as { data: string }[]).map((r) => JSON.parse(r.data) as Track);
  }

  track(id: string): Track | null {
    const row = this.db.prepare('SELECT data FROM tracks WHERE id = ?').get(id) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as Track) : null;
  }

  trackBySource(source: string): Track | null {
    const row = this.db.prepare('SELECT data FROM tracks WHERE source = ?').get(source) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as Track) : null;
  }

  saveTracks(tracks: Track[]): void {
    const put = this.db.prepare('INSERT INTO tracks (id, source, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET source = excluded.source, data = excluded.data');
    this.db.transaction(() => { for (const t of tracks) put.run(t.id, t.source, JSON.stringify(t)); })();
  }

  removeTracks(ids: string[]): void {
    const drop = this.db.prepare('DELETE FROM tracks WHERE id = ?');
    this.db.transaction(() => { for (const id of ids) drop.run(id); })();
  }

  saveWaveform(id: string, w: Waveform): void {
    this.db.prepare('INSERT OR REPLACE INTO waveforms (track_id, step, sample_rate, bands) VALUES (?, ?, ?, ?)').run(id, w.step, w.sampleRate, Buffer.from(w.bands));
  }

  waveform(id: string): Waveform | null {
    const row = this.db.prepare('SELECT step, sample_rate, bands FROM waveforms WHERE track_id = ?').get(id) as { step: number; sample_rate: number; bands: Buffer } | undefined;
    return row ? { step: row.step, sampleRate: row.sample_rate, bands: new Uint8Array(row.bands) } : null;
  }

  saveCover(id: string, mime: string, data: Uint8Array): void {
    this.db.prepare('INSERT OR REPLACE INTO covers (track_id, mime, data) VALUES (?, ?, ?)').run(id, mime, Buffer.from(data));
  }

  cover(id: string): { mime: string; data: Buffer } | null {
    return (this.db.prepare('SELECT mime, data FROM covers WHERE track_id = ?').get(id) as { mime: string; data: Buffer } | undefined) ?? null;
  }

  /** What a song service said about a song, so that nobody has to ask twice. */
  fact(key: string): { facts: Facts; at: number } | null {
    const row = this.db.prepare('SELECT at, data FROM facts WHERE key = ?').get(key) as { at: number; data: string } | undefined;
    return row ? { at: row.at, facts: JSON.parse(row.data) as Facts } : null;
  }

  saveFact(key: string, facts: Facts): void {
    this.db.prepare('INSERT OR REPLACE INTO facts (key, at, data) VALUES (?, ?, ?)').run(key, Date.now(), JSON.stringify(facts));
  }

  clearFacts(): void { this.db.prepare('DELETE FROM facts').run(); }

  lists(): TrackList[] {
    return (this.db.prepare('SELECT data FROM lists ORDER BY position').all() as { data: string }[]).map((r) => JSON.parse(r.data) as TrackList);
  }

  saveLists(lists: TrackList[]): void {
    const put = this.db.prepare('INSERT INTO lists (id, position, data) VALUES (?, ?, ?)');
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM lists').run();
      lists.forEach((l, i) => put.run(l.id, i, JSON.stringify(l)));
    })();
  }

  private state<T extends object>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT data FROM state WHERE key = ?').get(key) as { data: string } | undefined;
    return row ? { ...structuredClone(fallback), ...(JSON.parse(row.data) as T) } : structuredClone(fallback);
  }

  private saveState(key: string, value: object): void {
    this.db.prepare('INSERT OR REPLACE INTO state (key, data) VALUES (?, ?)').run(key, JSON.stringify(value));
  }

  settings(): Settings { return this.state('settings', DEFAULT_SETTINGS); }
  saveSettings(settings: Settings): void { this.saveState('settings', settings); }
  progress(): Progress { return this.state('progress', NEW_PROGRESS); }
  saveProgress(progress: Progress): void { this.saveState('progress', progress); }

  recordings(): Recording[] {
    return (this.db.prepare('SELECT data FROM recordings ORDER BY created_at').all() as { data: string }[]).map((r) => JSON.parse(r.data) as Recording);
  }

  saveRecording(recording: Recording): void {
    this.db.prepare('INSERT OR REPLACE INTO recordings (id, created_at, data) VALUES (?, ?, ?)').run(recording.id, recording.createdAt, JSON.stringify(recording));
  }

  removeRecording(id: string): void { this.db.prepare('DELETE FROM recordings WHERE id = ?').run(id); }
}
