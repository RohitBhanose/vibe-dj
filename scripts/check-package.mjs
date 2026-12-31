// Packaging check. The installer and the portable app exist and are newer than the source. Then both are used:
// the installer unpacks its app into .tmp/install, that app and the portable one are started like on a first evening,
// a song is played on each, and what leaves the app is measured in its own recording.
//
// The installer runs with /files-only, so it makes no shortcuts and no entry under "Installed apps". That part is the
// standard one of electron-builder and is not tried here, because the tests may not change this computer.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, _electron } from '@playwright/test';
import { root } from './root.mjs';
import { keepsFullSpeed } from './throttling.mjs';

const release = join(root, 'release'), work = join(root, '.tmp/package');
const fail = (message) => { console.error(message); process.exit(1); };
if (!existsSync(release)) fail('release/ does not exist. Run: npm run dist');
const exes = readdirSync(release).filter((f) => f.endsWith('.exe'));
const newest = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile()).reduce((max, f) => Math.max(max, statSync(join(f.parentPath, f.name)).mtimeMs), 0);
const source = Math.max(newest(join(root, 'src')), newest(join(root, 'build')), statSync(join(root, 'electron-builder.yml')).mtimeMs);
const found = {};
// Files of earlier versions may lie beside the new ones.
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
for (const [label, pattern] of [['installer', `Setup ${version}.exe`], ['portable app', `Portable ${version}.exe`]]) {
  const name = exes.find((f) => f.endsWith(pattern));
  if (!name) fail(`No ${label} of version ${version} in release/. Run: npm run dist`);
  const info = statSync(join(release, name));
  if (info.size < 60e6) fail(`${name} is only ${(info.size / 1e6).toFixed(1)} MB`);
  if (info.mtimeMs < source) fail(`${name} is older than the source. Run: npm run dist`);
  console.log(`${label}: release/${name} ${(info.size / 1e6).toFixed(1)} MB`);
  found[label] = join(release, name);
}

rmSync(work, { recursive: true, force: true });
for (const d of ['temp', 'install']) mkdirSync(join(work, d), { recursive: true });
const env = { ...process.env, TEMP: join(work, 'temp'), TMP: join(work, 'temp') };

/** The first evening: the practice songs are made, he opens the desk, loads a song, presses Play and records it. */
async function play(label, page, dataDir, processes) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForFunction(() => Boolean(window.app), null, { timeout: 60_000 });
  const start = Date.now();
  await page.waitForFunction(() => { const { library } = window.app; const t = [...library.tracks.values()].filter((x) => x.source.startsWith('practice:')); return t.length === 12 && t.every((x) => x.analysis) && !library.busy; }, null, { timeout: 120_000 });
  const prepared = (Date.now() - start) / 1000;
  await page.getByRole('button', { name: 'Full desk' }).click();
  await page.locator('.song-rows').getByText('Glass Garden').first().dblclick();
  await page.waitForFunction(() => window.app.engine.decks.some((d) => d.track?.title === 'Glass Garden'), null, { timeout: 30_000 });
  const deck = await page.evaluate(() => { const a = window.app; const d = a.engine.decks.findIndex((x) => x.track); a.engine.seek(d, 40); a.engine.setCrossfader(d); return d + 1; });
  await page.locator('[data-control="record"]').click();
  await page.locator(`[data-control="${deck}.play"]`).click();
  await page.waitForTimeout(4000);
  const peak = await page.evaluate(() => Math.max(...window.app.meter.peaks));
  await page.screenshot({ path: join(work, `${label}.png`) });
  await page.locator('[data-control="record"]').click();
  await page.waitForFunction(() => window.app.recordings.length > 0, null, { timeout: 15_000 });
  const wav = readFileSync(join(dataDir, 'recordings', readdirSync(join(dataDir, 'recordings')).find((f) => statSync(join(dataDir, 'recordings', f)).size > 100_000)));
  let sum = 0, n = 0;
  for (let i = 44; i + 1 < wav.length; i += 2) { sum += (wav.readInt16LE(i) / 32768) ** 2; n++; }
  const rms = Math.sqrt(sum / n);
  const slowed = (await processes()).filter((pid) => !keepsFullSpeed(pid));
  if (slowed.length > 0) fail(`${label}: Windows may slow down ${slowed.length} of its processes while another window is in front`);
  if (peak < 0.1 || rms < 0.02 || errors.length > 0) fail(`${label}: peak ${peak.toFixed(3)}, recorded loudness ${rms.toFixed(3)}. ${errors.join('. ')}`);
  console.log(`${label}: practice songs ready after ${prepared.toFixed(1)} s, plays with a peak of ${peak.toFixed(2)}, and its recording of ${(n / 88200).toFixed(1)} s has a loudness of ${rms.toFixed(3)} (silence is 0). Windows keeps all its processes at full speed`);
}

const install = join(work, 'install');
const { status } = spawnSync(found.installer, [`/files-only=${install}`], { env });
const exe = join(install, 'VIBE DJ.exe');
if (status !== 0 || !existsSync(exe)) fail(`The installer ended with ${status} and ${existsSync(exe) ? 'an' : 'no'} app in ${install}`);
console.log(`installer unpacked ${readdirSync(install).length} files and folders`);

const dataA = join(work, 'data-installed');
const app = await _electron.launch({ executablePath: exe, args: ['--mute-audio'], env: { ...env, VIBE_DJ_DATA: dataA } });
await play('installed', await app.firstWindow(), dataA, () => app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => m.pid)));
await app.close();

// The portable app is a shell around the real one, so it is reached through the debugging port instead.
const dataB = join(work, 'data-portable');
const port = 9400 + Math.floor(Math.random() * 400);
const shell = spawn(found['portable app'], ['--mute-audio', `--remote-debugging-port=${port}`], { env: { ...env, VIBE_DJ_DATA: dataB }, stdio: 'ignore' });
let browser = null;
for (let i = 0; i < 120 && !browser; i++) { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { await new Promise((r) => { setTimeout(r, 500); }); } }
if (!browser) { shell.kill(); fail('The portable app did not start within a minute'); }
const page = browser.contexts()[0].pages()[0] ?? await browser.contexts()[0].waitForEvent('page');
const session = await browser.newBrowserCDPSession();
await play('portable', page, dataB, async () => (await session.send('SystemInfo.getProcessInfo')).processInfo.map((p) => p.id));
const gone = new Promise((r) => { shell.once('exit', r); });
await page.evaluate(() => window.close()).catch(() => undefined);
await Promise.race([gone, new Promise((r) => { setTimeout(r, 20_000); })]);
if (shell.exitCode === null) { shell.kill(); fail('The portable app did not close'); }
console.log('Both apps closed cleanly');
process.exit(0);
