// The long evening: both decks play for 30 minutes with key lock and effects while the desk is on screen and the mix is
// recorded. It fails on an underrun, on more than 100 MB of memory growth, below 55 fps, or on a hole in the recording.
// For the last two thirds another window is in front, which is when Windows 11 slows programs down.
// Usage: npm run endurance [-- minutes]. Leave the laptop alone meanwhile, because every other program counts too.
import { cpSync, existsSync, mkdirSync, openSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { _electron } from '@playwright/test';
import { root } from './root.mjs';

const minutes = Number(process.argv[2] ?? 30);
const LIMITS = { growthMb: 100, fps: 55, underruns: 0, holeSeconds: 0 };
const data = join(root, '.tmp/endurance');
rmSync(data, { recursive: true, force: true });
mkdirSync(data, { recursive: true });
if (existsSync(join(root, '.tmp/seed'))) cpSync(join(root, '.tmp/seed'), data, { recursive: true });

const app = await _electron.launch({ args: ['--mute-audio', root], env: { ...process.env, VIBE_DJ_DATA: data, VIBE_DJ_TEST: '1', VIBE_DJ_QUIET: '1', VIBE_DJ_SIZE: '1536x816' } });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.waitForFunction(() => { const l = window.app?.library; return l && [...l.tracks.values()].filter((t) => t.analysis).length >= 12 && !l.busy; }, null, { timeout: 180_000 });
await page.getByRole('button', { name: 'Full desk' }).click();
await page.waitForSelector('main.desk');

// One mix after another. Everything goes through the commands he could write himself.
await page.evaluate(async () => {
  const { app } = window;
  const { desk, engine } = app;
  const songs = [...app.library.tracks.values()].filter((t) => t.source.startsWith('practice:') && t.analysis.grid.beatsPerBar === 4).sort((a, b) => a.analysis.bpm - b.analysis.bpm).map((t) => t.id);
  const night = { frames: 0, loads: 0, effects: 0, deckSeconds: 0, last: performance.now() };
  window.night = night;
  const count = () => { night.frames++; requestAnimationFrame(count); };
  requestAnimationFrame(count);
  let next = 0;
  const bring = async (deck) => {
    await desk.load(deck, songs[next++ % songs.length], { force: true });
    night.loads++;
    engine.seek(deck, 12);
    // Never exactly at its own tempo, so that key lock has work to do all the time.
    if (!engine.decks[1 - deck].playing) engine.setPitch(deck, 0.04);
    desk.scripts.run(`deck ${deck + 1} play_sync`);
  };
  await app.ctx.resume();
  desk.scripts.run('record');
  await bring(0);
  await bring(1);
  const EFFECTS = ['echo', 'reverb', 'flanger', 'cut'];
  let turn = 0;
  setInterval(() => {
    turn++;
    const deck = turn % 2;
    desk.scripts.run(`deck ${deck + 1} effect_active '${EFFECTS[(turn >> 1) % 4]}' on & wait 8bt & deck ${deck + 1} effect_active off`);
    if (turn % 3 === 0) desk.scripts.run(`deck ${2 - deck} loop 4 & wait 8bt & deck ${2 - deck} loop_exit`);
    if (turn % 4 === 0) desk.scripts.run(`auto_crossfade ${turn % 8 === 0 ? 35 : 65}%`);
    night.effects++;
  }, 9000);
  setInterval(() => {
    for (const deck of [0, 1]) {
      const d = engine.decks[deck];
      if (d.track && d.playing && engine.position(deck) > d.track.duration - 14) { void bring(deck); return; }
      if (d.track && !d.playing && !desk.loading[deck]) void bring(deck);
    }
  }, 1000);
});
await page.waitForTimeout(8000);

const read = async () => ({
  ...(await page.evaluate(() => {
    const { app, night } = window;
    const now = performance.now();
    const fps = (night.frames * 1000) / (now - night.last);
    night.frames = 0; night.last = now;
    const s = app.ctx.playbackStats;
    return { fps, underruns: s.underrunEvents, lost: s.underrunDuration, playing: app.engine.decks.filter((d) => d.playing).length, stretched: app.engine.decks.filter((d) => d.keyLock && Math.abs(d.pitch) > 0.0004).length, loads: night.loads, effects: night.effects, peak: Math.max(...app.meter.peaks) };
  })),
  front: await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused()),
  mb: await app.evaluate(({ app: a }) => a.getAppMetrics().reduce((sum, m) => sum + m.memory.privateBytes, 0) / 1024),
});
await read();
const start = await read();
const rows = [];
const began = Date.now();
let away = false, other = 0;
/** Another program takes the front. The app starts it, because Windows only lets a program do that when the one in front asked for it. */
const openOther = () => app.evaluate((_electron, file) => {
  const { spawn } = process.getBuiltinModule('node:child_process');
  return spawn(process.execPath, [file], { stdio: 'ignore' }).pid;
}, join(root, 'scripts/other-window.mjs'));
while (Date.now() - began < minutes * 60_000) {
  if (!away && Date.now() - began > minutes * 20_000) { away = true; other = await openOther(); }
  await page.waitForTimeout(10_000);
  const row = { at: (Date.now() - began) / 60_000, ...(await read()) };
  rows.push(row);
  if (rows.length % 6 === 0) console.log(`${row.at.toFixed(0).padStart(3)} min  ${row.fps.toFixed(0)} fps  ${row.mb.toFixed(0)} MB  underruns ${row.underruns - start.underruns}  songs ${row.loads}  effects ${row.effects}  peak ${row.peak.toFixed(2)}${row.front ? '' : '  behind another window'}`);
  // A broken limit cannot be made good again, so the run ends there and says when it was.
  if (row.underruns - start.underruns > LIMITS.underruns || row.fps < LIMITS.fps) {
    console.log(`Stopped at ${new Date().toLocaleTimeString('en-GB')} after ${row.at.toFixed(1)} minutes: ${row.underruns - start.underruns} underruns, ${row.fps.toFixed(1)} fps in the last ten seconds`);
    break;
  }
}
await page.screenshot({ path: join(root, '.tmp/endurance.png') });
await page.evaluate(() => window.app.desk.scripts.run('record'));
await page.waitForFunction(() => window.app.recordings.some((r) => r.gig === null), null, { timeout: 60_000 });
const recording = await page.evaluate(() => { const r = window.app.recordings.find((x) => x.gig === null); return { id: r.id, duration: r.duration, mixes: r.timeline.transitions.length }; });
// Number 0 would be this script itself.
try { if (other) process.kill(other); } catch { /* he has closed it himself */ }
await app.close();

// Nothing under -50 dB for more than a quarter of a second, once both songs play.
const file = openSync(join(data, 'recordings', `${recording.id}.wav`), 'r');
const block = Buffer.alloc(44100 * 4 / 20);
let quiet = 0, hole = 0, seconds = 0;
for (let at = 44; ; at += block.length) {
  const n = readSync(file, block, 0, block.length, at);
  if (n < block.length) break;
  let sum = 0;
  for (let i = 0; i < n; i += 2) sum += (block.readInt16LE(i) / 32768) ** 2;
  quiet = seconds > 5 && Math.sqrt(sum / (n / 2)) < 0.003 ? quiet + 0.05 : 0;
  hole = Math.max(hole, quiet);
  seconds += 0.05;
}
// Memory goes up and down with every song and every clean-up, so the lowest points are compared: minutes 1 to 4 and the last 3.
const low = (from, to) => Math.min(...rows.filter((r) => r.at >= from && r.at <= to).map((r) => r.mb));
const span = Math.min(3, minutes / 4);
const result = {
  minutes: rows.at(-1).at, underruns: rows.at(-1).underruns - start.underruns, lostMs: (rows.at(-1).lost - start.lost) * 1000,
  slowestFps: Math.min(...rows.map((r) => r.fps)), averageFps: rows.reduce((s, r) => s + r.fps, 0) / rows.length,
  memoryStart: low(Math.min(1, span), Math.min(1, span) + span), memoryEnd: low(minutes - span, minutes + 1), behind: rows.filter((r) => !r.front).length / rows.length, bothPlaying: rows.filter((r) => r.playing === 2).length / rows.length,
  keyLockAtWork: rows.filter((r) => r.stretched === 2).length / rows.length, songs: rows.at(-1).loads, effects: rows.at(-1).effects, recordedSeconds: seconds, longestHole: hole, mixes: recording.mixes, errors,
};
result.growth = result.memoryEnd - result.memoryStart;
writeFileSync(join(root, '.tmp/endurance.json'), JSON.stringify({ result, rows }, null, 1));
const checks = [
  ['underruns', result.underruns <= LIMITS.underruns, `${result.underruns} (${result.lostMs.toFixed(0)} ms)`],
  ['memory growth under 100 MB', result.growth < LIMITS.growthMb, `${result.growth.toFixed(0)} MB (${result.memoryStart.toFixed(0)} to ${result.memoryEnd.toFixed(0)})`],
  ['behind another window', result.behind > 0.5, `${(result.behind * 100).toFixed(1)}% of the checks`],
  ['55 fps or better', result.slowestFps >= LIMITS.fps, `slowest ten seconds ${result.slowestFps.toFixed(1)}, average ${result.averageFps.toFixed(1)}`],
  ['both decks playing', result.bothPlaying > 0.97, `${(result.bothPlaying * 100).toFixed(1)}% of the checks, ${result.songs} songs, ${result.effects} effects`],
  ['key lock at work on both', result.keyLockAtWork > 0.9, `${(result.keyLockAtWork * 100).toFixed(1)}% of the checks`],
  ['recording without a hole', hole < 0.26 && seconds > minutes * 58, `${(seconds / 60).toFixed(1)} minutes, longest quiet moment ${hole.toFixed(2)} s, ${result.mixes} mixes`],
  ['no errors', errors.length === 0, errors.slice(0, 3).join('. ') || 'none'],
];
for (const [name, ok, value] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(28)} ${value}`);
const ok = checks.every(([, good]) => good);
console.log(ok ? `ENDURANCE: PASS after ${result.minutes.toFixed(1)} minutes` : 'ENDURANCE: FAILED');
process.exitCode = ok ? 0 : 1;
