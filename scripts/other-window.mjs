// A small window of another program, put in front during the endurance run. Windows then treats the app as being in the background.
import { join } from 'node:path';
import { app, BrowserWindow, screen } from 'electron';
import { root } from './root.mjs';

app.setPath('userData', join(root, '.tmp/other-window'));
app.whenReady().then(() => {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({ width: 380, height: 150, x: width - 400, y: height - 170, resizable: false, title: 'VIBE DJ is being tested', backgroundColor: '#1d1916' });
  win.setMenu(null);
  const text = 'VIBE DJ is playing a long test evening. This window closes by itself at the end.';
  void win.loadURL(`data:text/html,${encodeURIComponent(`<title>VIBE DJ is being tested</title><body style="font:16px/1.5 Segoe UI;color:#f3e9dc;margin:24px">${text}</body>`)}`);
  win.focus();
});
app.on('window-all-closed', () => app.quit());
