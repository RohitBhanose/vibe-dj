import { join, normalize, sep } from 'node:path';
import { readFile } from 'node:fs/promises';
import { app, BrowserWindow, Menu, protocol, session } from 'electron';

const dataDir = process.env.VIBE_DJ_DATA;
if (dataDir) app.setPath('userData', dataDir);

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const MIME: Record<string, string> = {
  html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml',
  woff2: 'font/woff2', png: 'image/png', json: 'application/json', wasm: 'application/wasm',
};

function serveRenderer(): void {
  const root = join(import.meta.dirname, '../renderer');
  protocol.handle('app', async (request) => {
    const path = normalize(join(root, decodeURIComponent(new URL(request.url).pathname)));
    if (!path.startsWith(root + sep)) return new Response('Forbidden', { status: 403 });
    try {
      const body = await readFile(path);
      const type = MIME[path.split('.').pop() ?? ''] ?? 'application/octet-stream';
      return new Response(new Uint8Array(body), { headers: { 'content-type': type } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

/** The app works offline and sends nothing anywhere: every request that is not local is refused. */
function blockNetwork(): void {
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    done({ cancel: !/^(app|blob|data|devtools|file):/.test(details.url) });
  });
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1600, height: 940, minWidth: 1280, minHeight: 720, useContentSize: true,
    show: false, backgroundColor: '#1d1916', title: 'VIBE DJ',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.once('ready-to-show', () => win.show());
  void win.loadURL(`app://vibe/${process.env.VIBE_DJ_PAGE ?? 'index.html'}`);
}

void app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  serveRenderer();
  blockNetwork();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
