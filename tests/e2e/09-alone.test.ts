import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@playwright/test';
import { expect, launch, prepared, ROOT } from './harness';

test('E4 with no network at all the first evening works, and nothing tries to leave the computer', async () => {
  const { app, page, errors } = await launch({ seeded: false, at: 'map' });
  // Every way out of the main process and of the page is watched from here on, and the network is gone.
  await app.evaluate(({ session, net }) => {
    const g = globalThis as unknown as { calls: string[] };
    g.calls = [];
    const socket = process.getBuiltinModule('node:net').Socket.prototype as unknown as { connect: (...a: unknown[]) => unknown };
    const connect = socket.connect;
    socket.connect = function (this: unknown, ...a: unknown[]) { const first = JSON.stringify(a[0] ?? null); if (!first.includes('\\\\.\\pipe') && !first.includes('\\\\?\\pipe')) g.calls.push(`socket ${first}`); return connect.apply(this, a); };
    const dns = process.getBuiltinModule('node:dns') as unknown as { lookup: (...a: unknown[]) => unknown };
    const lookup = dns.lookup;
    dns.lookup = (...a: unknown[]) => { g.calls.push(`lookup ${String(a[0])}`); return lookup(...a); };
    const request = net.request.bind(net);
    net.request = (o) => { g.calls.push(`request ${JSON.stringify(o)}`); return request(o); };
    session.defaultSession.enableNetworkEmulation({ offline: true });
  });
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await prepared(page);
  await page.reload();
  await page.waitForFunction(() => Boolean(window.app));
  await page.getByRole('button', { name: 'Make some sound' }).click();
  await page.evaluate(async () => {
    const { app } = window;
    await app.openDesk('full');
    await app.library.import([]);
    await app.desk.load(0, 'practice-last-local', { force: true });
    app.engine.play(0);
  });
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => Math.max(...window.app.meter.peaks))).toBeGreaterThan(0.05);
  expect(asked.length).toBeGreaterThan(3);
  expect(asked.filter((u) => !/^(app|blob|data):/.test(u))).toEqual([]);
  // Even a page that wanted to could not reach out.
  const tries = await page.evaluate(async () => Promise.all(['https://example.com/', 'http://127.0.0.1:9/'].map((u) => fetch(u, { mode: 'no-cors' }).then(() => 'got through', () => 'refused'))));
  expect(tries).toEqual(['refused', 'refused']);
  expect(await app.evaluate(() => (globalThis as unknown as { calls: string[] }).calls)).toEqual([]);
  expect(errors.filter((e) => !/ERR_BLOCKED_BY_CLIENT|ERR_INTERNET_DISCONNECTED|Refused to connect|Content Security Policy/.test(e))).toEqual([]);
  await app.close();
});

/** The two places that may go online, both only after a press on the page Pairs. Each stands here word for word, so any other way out, or a changed one, fails. */
const ONLINE: Record<string, string[]> = {
  'main/lookup.ts': ['globalThis.fetch(url, init)', 'this.fetch(url, {'],
  'main/api.ts': ["shell.openExternal('https://console.cloud.google.com/apis/library/youtube.googleapis.com')"],
};

test('E4 our own code opens nothing but its own files, apart from the lookup of Pairs at six fixed addresses, and the stem separator is told to stay offline', () => {
  const src = join(ROOT, 'src');
  let fetches = 0;
  for (const f of readdirSync(src, { recursive: true }).map(String).filter((n) => /\.tsx?$/.test(n))) {
    let code = readFileSync(join(src, f), 'utf8');
    for (const way of ONLINE[f.replaceAll('\\', '/')] ?? []) { expect(code.split(way), `${f}: ${way}`).toHaveLength(2); code = code.replace(way, ''); }
    expect(code, f).not.toMatch(/XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection|from 'node:(http|https|http2|net|tls|dgram|dns)'|\bnet\.fetch|autoUpdater|crashReporter|openExternal/);
    // Either an address of the app itself, or a value whose type says that it begins with a slash.
    for (const [, target] of code.matchAll(/\bfetch\(([^)]*)/g)) { fetches++; if (target === 'path') expect(code).toContain('(path: `/${string}`)'); else expect(target, f).toMatch(/^[`']\//); }
  }
  expect(fetches).toBe(2);
  const lookup = readFileSync(join(src, 'main/lookup.ts'), 'utf8');
  expect(lookup).toContain("const HOSTS = ['music.apple.com', 'itunes.apple.com', 'www.googleapis.com', 'api.reccobeats.com', 'musicbrainz.org', 'open.spotify.com'];");
  expect(lookup).toContain("if (!HOSTS.includes(new URL(url).hostname)) throw new Error('That address is not allowed.');");
  expect(readFileSync(join(src, 'main/stems.ts'), 'utf8')).toContain("HF_HUB_OFFLINE: '1'");
});
