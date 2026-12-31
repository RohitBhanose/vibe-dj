import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { Readable } from 'node:stream';
import { app, BrowserWindow, ipcMain, Menu, protocol, session } from 'electron';
import { API_NAMES, type VibeApi } from '@/shared/model';
import { createApi, recordingPath } from './api';
import { keepFullSpeed, SOUND_FIRST } from './full-speed';
import { Stems } from './stems';
import { Store } from './store';

if (process.env.VIBE_DJ_DATA) app.setPath('userData', process.env.VIBE_DJ_DATA);

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);
// Pictures for the tests are always taken at one pixel per pixel, whatever the scaling of this laptop is.
if (process.env.VIBE_DJ_TEST && process.env.VIBE_DJ_SIZE) app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');
app.commandLine.appendSwitch(...SOUND_FIRST);

const MIME: Record<string, string> = {
  html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png',
  json: 'application/json', wasm: 'application/wasm', wav: 'audio/wav', flac: 'audio/flac', mp3: 'audio/mpeg', m4a: 'audio/mp4',
  aac: 'audio/aac', ogg: 'audio/ogg',
};
const typeOf = (path: string): string => MIME[extname(path).slice(1).toLowerCase()] ?? 'application/octet-stream';

let window: BrowserWindow | null = null;

/** Local files, with ranges so that a long recording can be played from any point without loading all of it. */
function sendFile(path: string, range: string | null): Response {
  if (!existsSync(path)) return new Response('Not found', { status: 404 });
  const { size } = statSync(path);
  const match = /^bytes=(\d+)-(\d*)$/.exec(range ?? '');
  const start = match ? Number(match[1]) : 0;
  const end = match?.[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end && size > 0) return new Response(null, { status: 416 });
  const body = size === 0 ? null : (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream);
  return new Response(body, {
    status: match ? 206 : 200,
    headers: {
      'content-type': typeOf(path), 'content-length': String(end - start + 1), 'accept-ranges': 'bytes',
      ...(match ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
    },
  });
}

/** One private address space for the page, the player's songs, stems, covers and recordings. Paths never come from the page, only ids. */
function serve(store: Store, stems: Stems, folder: string): void {
  const root = join(import.meta.dirname, '../renderer');
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    const [kind, id = '', part = ''] = url.pathname.slice(1).split('/').map(decodeURIComponent);
    const range = request.headers.get('range');
    if (kind === 'media') {
      const track = store.track(id);
      return track && !track.source.startsWith('practice:') ? sendFile(track.source, range) : new Response('Not found', { status: 404 });
    }
    if (kind === 'sample') {
      const path = store.settings().samples[Number(id)];
      return path ? sendFile(path, range) : new Response('Not found', { status: 404 });
    }
    if (kind === 'stem') { const path = stems.file(id, part); return path ? sendFile(path, range) : new Response('Not found', { status: 404 }); }
    if (kind === 'recording') return /^[\w-]+$/.test(id) ? sendFile(recordingPath(folder, id), range) : new Response('Not found', { status: 404 });
    if (kind === 'cover') {
      const cover = store.cover(id);
      return cover ? new Response(new Uint8Array(cover.data), { headers: { 'content-type': cover.mime } }) : new Response('Not found', { status: 404 });
    }
    const path = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!path.startsWith(root + sep)) return new Response('Forbidden', { status: 403 });
    try {
      return new Response(new Uint8Array(await readFile(path)), { headers: { 'content-type': typeOf(path) } });
    } catch { return new Response('Not found', { status: 404 }); }
  });
}

/**
 * What the player has here stays here: the window itself reaches nothing but local files. Only `lookup.ts` goes online, to five fixed addresses,
 * when the player asks which songs go together, and only with the link or the names of those songs.
 */
function lockDown(): void {
  const s = session.defaultSession;
  s.webRequest.onBeforeRequest((details, done) => { done({ cancel: !/^(app|blob|data|devtools):/.test(details.url) }); });
  const granted = ['media', 'midi', 'midiSysex', 'speaker-selection', 'fullscreen'];
  s.setPermissionRequestHandler((_contents, permission, done) => done(granted.includes(permission)));
  s.setPermissionCheckHandler((_contents, permission) => granted.includes(permission));
  s.setSpellCheckerEnabled(false);
}

function createWindow(): void {
  const testing = Boolean(process.env.VIBE_DJ_TEST);
  const [width = 1600, height = 900] = (process.env.VIBE_DJ_SIZE ?? '').split('x').filter(Boolean).map(Number);
  const win = new BrowserWindow({
    width, height, minWidth: 1280, minHeight: 720, useContentSize: true, show: false, backgroundColor: '#1d1916', title: 'VIBE DJ',
    enableLargerThanScreen: testing,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false,
    },
  });
  window = win;
  win.on('closed', () => { window = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // The page may start itself again, after a backup was restored, and go nowhere else.
  win.webContents.on('will-navigate', (event) => { if (event.url !== win.webContents.getURL()) event.preventDefault(); });
  win.once('ready-to-show', () => {
    if (!testing) win.maximize();
    // Test runs can stay out of the way while somebody works at the computer.
    if (testing && process.env.VIBE_DJ_QUIET) win.showInactive(); else win.show();
  });
  void win.loadURL(`app://vibe/${process.env.VIBE_DJ_PAGE ?? 'index.html'}`);
}

if (!app.requestSingleInstanceLock({ data: app.getPath('userData') })) app.quit();
else {
  app.on('second-instance', () => { window?.restore(); window?.focus(); });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    const folder = app.getPath('userData');
    const store = new Store(folder);
    const stems = new Stems(folder, () => store.settings().stemCacheGb, (progress) => window?.webContents.send('stems', progress));
    const api = createApi(store, stems, folder, () => window);
    ipcMain.handle('vibe', (_event, name: keyof VibeApi, args: unknown[]) => {
      if (!API_NAMES.includes(name)) throw new Error(`Unknown call ${String(name)}`);
      return (api[name] as (...a: unknown[]) => Promise<unknown>)(...args);
    });
    serve(store, stems, folder);
    lockDown();
    createWindow();
    keepFullSpeed();
    void store.backup();
    const timer = setInterval(() => { void store.backup(); }, 10 * 60_000);

    let closing = false;
    app.on('before-quit', (event) => {
      if (closing) return;
      event.preventDefault();
      closing = true;
      clearInterval(timer);
      stems.stop();
      void store.backup().finally(() => { store.close(); app.quit(); });
    });
  });
  app.on('window-all-closed', () => app.quit());
}
