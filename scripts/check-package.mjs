// Packaging check: the installer and the portable app exist, are plausible in size and are newer than the source.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const release = join(root, 'release');
const fail = (message) => { console.error(message); process.exit(1); };
if (!existsSync(release)) fail('release/ does not exist. Run: npm run dist');
const exes = readdirSync(release).filter((f) => f.endsWith('.exe'));
const newest = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile()).reduce((max, f) => Math.max(max, statSync(join(f.parentPath, f.name)).mtimeMs), 0);
const source = newest(join(root, 'src'));
for (const [label, pattern] of [['installer', /Setup.*\.exe$/], ['portable app', /Portable.*\.exe$/]]) {
  const name = exes.find((f) => pattern.test(f));
  if (!name) fail(`No ${label} in release/. Run: npm run dist`);
  const info = statSync(join(release, name));
  if (info.size < 60e6) fail(`${name} is only ${(info.size / 1e6).toFixed(1)} MB`);
  if (info.mtimeMs < source) fail(`${name} is older than the source. Run: npm run dist`);
  console.log(`${label}: release/${name} ${(info.size / 1e6).toFixed(1)} MB`);
}
if (!existsSync(join(release, 'win-unpacked', 'VIBE DJ.exe'))) fail('release/win-unpacked is missing the app');
