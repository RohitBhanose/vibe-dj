import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { app, dialog, shell, type BrowserWindow } from 'electron';
import { NEW_PROGRESS, type Recording, type VibeApi } from '@/shared/model';
import { AUDIO_TYPES, audioFilesIn, findMoved, importFile, isAudio } from './importer';
import { Lookup } from './lookup';
import mp3Worker from './mp3-worker?nodeWorker';
import type { Stems } from './stems';
import type { Store } from './store';
import { repairWav, WavWriter } from './wav';

const SAMPLE_RATE = 44100;

export const recordingPath = (folder: string, id: string): string => join(folder, 'recordings', `${id}.wav`);

/** In tests the file dialogs answer from this variable, because nobody is there to click them. */
const scripted = (): string | null => (process.env.VIBE_DJ_TEST ? process.env.VIBE_DJ_DIALOG ?? null : null);

/** Tests put a file with ready answers here: parts of addresses, and what comes back from there. Without one, nothing answers. */
async function answerInTests(url: string): Promise<Response> {
  const file = process.env.VIBE_DJ_ANSWERS;
  const answers = file ? JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown> : {};
  const hit = Object.entries(answers).find(([part]) => decodeURIComponent(url.replaceAll('+', ' ')).includes(part));
  if (!hit) throw new Error('offline');
  return new Response(typeof hit[1] === 'string' ? hit[1] : JSON.stringify(hit[1]));
}

/** A set that was cut off by a crash is kept if it is worth keeping. */
function rescueRecordings(store: Store, folder: string): void {
  const known = new Set(store.recordings().map((r) => `${r.id}.wav`));
  for (const name of readdirSync(join(folder, 'recordings'))) {
    if (known.has(name) || !/^[\w-]+\.wav$/.test(name)) continue;
    const path = join(folder, 'recordings', name);
    const duration = repairWav(path, SAMPLE_RATE);
    if (duration < 60) rmSync(path, { force: true });
    else store.saveRecording({ id: name.slice(0, -4), name: 'Mix that was cut off', gig: null, createdAt: Math.round(statSync(path).birthtimeMs), duration, timeline: { spans: [], moments: [], transitions: [], barSeconds: 2 } });
  }
}

export function createApi(store: Store, stems: Stems, folder: string, window: () => BrowserWindow | null): VibeApi {
  mkdirSync(join(folder, 'recordings'), { recursive: true });
  rescueRecordings(store, folder);
  // Tests never go online by themselves. They answer in place of the services.
  const lookup = new Lookup(store, () => app.getLocaleCountryCode(), process.env.VIBE_DJ_TEST ? answerInTests : undefined);
  const active = new Map<string, { writer: WavWriter; recording: Recording }>();
  const filters = [{ name: 'Music', extensions: AUDIO_TYPES }];

  const pickOpen = async (options: Electron.OpenDialogOptions): Promise<string[]> => {
    const answer = scripted();
    if (answer !== null) return answer.split('|').filter(Boolean);
    const win = window();
    const { canceled, filePaths } = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return canceled ? [] : filePaths;
  };
  const pickSave = async (defaultName: string, extension: string): Promise<string | null> => {
    const answer = scripted();
    if (answer !== null) return answer;
    const options = { defaultPath: join(app.getPath('music'), defaultName), filters: [{ name: extension.toUpperCase(), extensions: [extension] }] };
    const win = window();
    const { canceled, filePath } = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    return canceled || !filePath ? null : filePath;
  };

  return {
    async boot() {
      const tracks = store.tracks().map((t) => (t.source.startsWith('practice:') ? t : { ...t, missing: !existsSync(t.source) }));
      return {
        tracks, lists: store.lists(), settings: store.settings(), progress: store.progress(), recordings: store.recordings(),
        recovered: store.recovered, version: app.getVersion(), testing: Boolean(process.env.VIBE_DJ_TEST),
      };
    },
    async saveTracks(tracks) { store.saveTracks(tracks); },
    async removeTracks(ids) { store.removeTracks(ids); },
    async saveWaveform(id, waveform) { store.saveWaveform(id, waveform); },
    async loadWaveform(id) { return store.waveform(id); },
    async saveLists(lists) { store.saveLists(lists); },
    async saveSettings(settings) { store.saveSettings(settings); stems.trim(); },
    async saveProgress(progress) { store.saveProgress(progress); },
    async pickFiles() { return pickOpen({ title: 'Add songs', properties: ['openFile', 'multiSelections'], filters }); },
    async pickFolder() {
      const [picked] = await pickOpen({ title: 'Add a folder of songs', properties: ['openDirectory'] });
      return picked ? audioFilesIn(picked) : [];
    },
    async musicFolder() {
      const folder = process.env.VIBE_DJ_TEST ? process.env.VIBE_DJ_FOLDERS?.split('|')[0] : app.getPath('music');
      return folder ? audioFilesIn(folder).catch(() => []) : [];
    },
    async unfold(paths) {
      const all = await Promise.all(paths.map(async (path) => (statSync(path, { throwIfNoEntry: false })?.isDirectory() ? audioFilesIn(path) : [path])));
      return all.flat();
    },
    async gone(paths) { return paths.filter((path) => !existsSync(path)); },
    async findMoved(ids) {
      const all = store.tracks().filter((t) => !t.source.startsWith('practice:'));
      const lost = all.filter((t) => ids.includes(t.id) && !existsSync(t.source));
      const beside = all.flatMap((t) => (existsSync(t.source) ? [dirname(t.source)] : []));
      // Tests stay out of the real music folder.
      const usual = process.env.VIBE_DJ_TEST ? (process.env.VIBE_DJ_FOLDERS ?? '').split('|').filter(Boolean) : (['music', 'downloads', 'desktop'] as const).map((name) => app.getPath(name));
      const found = (await findMoved(lost, [...beside, ...usual])).filter((f) => !store.trackBySource(f.source));
      store.saveTracks(found.map((f) => ({ ...lost.find((t) => t.id === f.id)!, source: f.source, missing: false })));
      return found;
    },
    async importFiles(paths) {
      const results = [];
      for (const path of paths) results.push(await importFile(store, path));
      return results;
    },
    async relocate(id) {
      const track = store.track(id);
      const [path] = await pickOpen({ title: `Find ${track?.title ?? 'the song'}`, properties: ['openFile'], filters });
      if (!track || !path || !isAudio(path)) return null;
      const taken = store.trackBySource(path);
      if (taken && taken.id !== id) return null;
      const moved = { ...track, source: path, missing: false };
      store.saveTracks([moved]);
      return moved;
    },
    async startRecording(name, gig) {
      const id = randomUUID();
      const recording: Recording = { id, name, gig, createdAt: Date.now(), duration: 0, timeline: { spans: [], moments: [], transitions: [], barSeconds: 2 } };
      active.set(id, { writer: new WavWriter(recordingPath(folder, id), SAMPLE_RATE), recording });
      return id;
    },
    async appendRecording(id, pcm) { active.get(id)?.writer.append(pcm); },
    async finishRecording(id, timeline) {
      const entry = active.get(id);
      if (!entry) throw new Error('That recording is not running.');
      active.delete(id);
      const recording = { ...entry.recording, duration: entry.writer.finish(), timeline };
      store.saveRecording(recording);
      return recording;
    },
    async deleteRecording(id) {
      store.removeRecording(id);
      if (/^[\w-]+$/.test(id)) rmSync(recordingPath(folder, id), { force: true });
    },
    async exportRecording(id, format) {
      const recording = store.recordings().find((r) => r.id === id);
      if (!recording) return null;
      const to = await pickSave(`${recording.name.replace(/[<>:"/\\|?*]/g, '')}.${format}`, format);
      if (!to) return null;
      const from = recordingPath(folder, id);
      if (format === 'wav') copyFileSync(from, to);
      else {
        await new Promise<void>((done, fail) => {
          const worker = mp3Worker({ workerData: { from, to, sampleRate: SAMPLE_RATE } });
          worker.once('message', () => done());
          worker.once('error', fail);
        });
      }
      return to;
    },
    async pickSample() { return (await pickOpen({ title: 'Choose a sound', properties: ['openFile'], filters }))[0] ?? null; },
    async stemStatus() { return stems.status(); },
    async separate(id, pcm) { await stems.separate(id, pcm); },
    async cancelSeparation() { stems.cancel(); },
    async pauseSeparation(paused) { stems.pause(paused); },
    async storeRoughStems(id, parts) { stems.storeRough(id, parts); },
    async clearStems() { stems.clear(); },
    async saveBackup() {
      const to = await pickSave(`VIBE DJ backup ${new Date().toISOString().slice(0, 10)}.db`, 'db');
      if (to) await store.backup(to);
      return to;
    },
    async restoreBackup() {
      const [from] = await pickOpen({ title: 'Choose a backup', properties: ['openFile'], filters: [{ name: 'VIBE DJ backup', extensions: ['db'] }] });
      if (!from) return null;
      await store.backup(join(folder, 'backup', `before-restore-${Date.now()}.db`));
      return store.restore(from);
    },
    async resetProgress() {
      await store.backup(join(folder, 'backup', `before-reset-${Date.now()}.db`));
      store.saveProgress(NEW_PROGRESS);
    },
    async showDataFolder() { await shell.openPath(folder); },
    async readPlaylist(link) { return lookup.playlist(link, store.settings().youtubeKey.trim()); },
    async songFacts(songs, step, first) { if (first) lookup.restart(); return lookup.facts(songs, step); },
    async openKeyPage() { if (!process.env.VIBE_DJ_TEST) await shell.openExternal('https://console.cloud.google.com/apis/library/youtube.googleapis.com'); },
  };
}
