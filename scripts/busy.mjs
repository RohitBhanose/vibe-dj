// Can other programs push the music aside? Both decks play with key lock while every thread of the processor is kept busy,
// first by as many programs as it has threads, then by twice as many. Lost blocks of 10 ms are counted.
// Usage: npm run busy [-- seconds]. It takes the whole laptop for that time.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { _electron } from '@playwright/test';
import { root } from './root.mjs';

/** One lost block now and then can happen when nothing at all is left. The app lost 13 to 42 of them, in bursts, before it asked to go first. */
const LIMIT = 3;
const seconds = Number(process.argv[2] ?? 20);
const data = join(root, '.tmp/busy');
rmSync(data, { recursive: true, force: true });
mkdirSync(data, { recursive: true });
if (existsSync(join(root, '.tmp/seed'))) cpSync(join(root, '.tmp/seed'), data, { recursive: true });
const app = await _electron.launch({ args: ['--mute-audio', root], env: { ...process.env, VIBE_DJ_DATA: data, VIBE_DJ_TEST: '1', VIBE_DJ_QUIET: '1', VIBE_DJ_SIZE: '1536x816' } });
const page = await app.firstWindow();
await page.waitForFunction(() => { const l = window.app?.library; return l && [...l.tracks.values()].filter((t) => t.analysis).length >= 12 && !l.busy; }, null, { timeout: 180_000 });
await page.evaluate(async () => {
  const { app: a } = window;
  const { desk, engine } = a;
  await a.saveSettings({ openAll: true });
  await a.openDesk('full');
  engine.setMaster(0.12);
  await desk.load(0, 'practice-glass-garden', { force: true });
  await desk.load(1, 'practice-last-local', { force: true });
  for (const d of [0, 1]) { engine.setPitch(d, 0.03 + d * 0.01); engine.seek(d, 10); engine.play(d); }
  engine.setCrossfader(0.5);
});
// The app asks for its place within two seconds after a process has started.
await page.waitForTimeout(3000);
const lost = () => page.evaluate(() => window.app.ctx.playbackStats.underrunEvents);
let ok = true;
for (const times of [0, 1, 2]) {
  const others = Array.from({ length: availableParallelism() * times }, () => spawn(process.execPath, ['-e', 'for(;;)Math.sqrt(Math.random())'], { stdio: 'ignore' }));
  const before = await lost();
  await page.waitForTimeout((times === 0 ? 5 : seconds) * 1000);
  const count = await lost() - before;
  for (const other of others) other.kill();
  const good = count <= (times === 0 ? 0 : LIMIT);
  ok &&= good;
  console.log(`${good ? 'PASS' : 'FAIL'}  ${String(others.length).padStart(2)} busy programs beside it: ${count} of ${(times === 0 ? 5 : seconds) * 100} blocks lost`);
  await page.waitForTimeout(800);
}
await app.close();
console.log(ok ? 'BUSY: PASS' : 'BUSY: FAILED');
process.exitCode = ok ? 0 : 1;
