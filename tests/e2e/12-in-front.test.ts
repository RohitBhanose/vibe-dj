import { expect, test } from '@playwright/test';
import koffi from 'koffi';
import { launch, type Running } from './harness';

let run: Running;
test.beforeAll(async () => { run = await launch({ at: 'map' }); });
test.afterAll(async () => { expect(run.errors).toEqual([]); await run.app.close(); });

/** What Windows was told about the speed of a process: [1, 0] means "never slow this one down". */
function throttling(pid: number): [number, number] {
  const kernel = koffi.load('kernel32.dll');
  const open = kernel.func('OpenProcess', 'void *', ['uint32', 'bool', 'uint32']);
  const get = kernel.func('GetProcessInformation', 'bool', ['void *', 'int', 'void *', 'uint32']);
  const handle: unknown = open(0x1000, false, pid);
  const state = Buffer.alloc(12);
  state.writeUInt32LE(1, 0);
  expect(get(handle, 4, state, 12)).toBe(true);
  kernel.func('CloseHandle', 'bool', ['void *'])(handle);
  return [state.readUInt32LE(4) & 1, state.readUInt32LE(8) & 1];
}

test('E6 the music keeps its full speed when he works in another window or minimises the app', async () => {
  const { app, page } = run;
  await page.getByRole('button', { name: 'Full desk' }).click();
  await page.evaluate(async () => {
    const { desk, engine, library } = window.app;
    const ids = [...library.tracks.keys()];
    for (const d of [0, 1] as const) { await desk.load(d, ids[d]!, { force: true }); engine.setPitch(d, 0.04); engine.play(d); }
  });
  const processes = () => app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => ({ pid: m.pid, type: m.name ?? m.type })));
  await expect.poll(async () => (await processes()).filter((p) => throttling(p.pid).join() !== '1,0').map((p) => p.type), { timeout: 8000 }).toEqual([]);
  expect((await processes()).length).toBeGreaterThan(3);

  // The best of several tries, so that other programs do not count.
  const speed = async () => {
    const times: number[] = [];
    for (let i = 0; i < 6; i++) {
      times.push(await page.evaluate(() => { const start = performance.now(); let x = 0; for (let k = 1; k < 2e6; k++) x += Math.sin(k) * Math.sqrt(k); return x === 0 ? 0 : performance.now() - start; }));
      await page.waitForTimeout(300);
    }
    return Math.min(...times);
  };
  const inFront = await speed();
  for (const away of ['blur', 'minimize'] as const) {
    await app.evaluate(({ BrowserWindow }, what) => { BrowserWindow.getAllWindows()[0]![what](); }, away);
    // Windows takes a moment to hand the focus on.
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFocused())).toBe(false);
    await page.waitForTimeout(500);
    // Slowed down it takes five to six times as long.
    expect(await speed(), away).toBeLessThan(inFront * 2);
  }
  expect(await page.evaluate(() => window.app.engine.decks.every((d) => d.playing))).toBe(true);
});
