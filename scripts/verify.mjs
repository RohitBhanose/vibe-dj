// Runs every check and prints one line per suite. Independent suites share the machine;
// suites that measure real-time behaviour run alone so load cannot distort them.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './root.mjs';

const outDir = join(root, '.tmp/verify');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const bin = (pkg, file) => join(root, 'node_modules', pkg, file);
const VITEST = bin('vitest', 'vitest.mjs');
const PLAYWRIGHT = bin('@playwright/test', 'cli.js');

const run = (args, env = {}) => new Promise((done) => {
  const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, windowsHide: true });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  child.on('close', (code) => done({ code: code ?? 1, output }));
});

const plain = (name, args) => async () => {
  const start = Date.now();
  const { code, output } = await run(args);
  return { name, ok: code === 0, passed: code === 0 ? 1 : 0, failed: code === 0 ? 0 : 1, skipped: 0, seconds: (Date.now() - start) / 1000, names: code === 0 ? [] : [name], output };
};

const vitest = (name) => async () => {
  const start = Date.now();
  const file = join(outDir, `${name}.json`);
  const { code, output } = await run([VITEST, 'run', '--project', name, '--reporter=json', `--outputFile=${file}`]);
  if (!existsSync(file)) return { name, ok: false, passed: 0, failed: 1, skipped: 0, seconds: (Date.now() - start) / 1000, names: [`${name}: no report`], output };
  const report = JSON.parse(readFileSync(file, 'utf8'));
  const tests = report.testResults.flatMap((f) => f.assertionResults);
  const failed = tests.filter((t) => t.status === 'failed');
  const skipped = tests.filter((t) => t.status !== 'failed' && t.status !== 'passed');
  const broken = report.testResults.filter((f) => f.status === 'failed' && f.assertionResults.length === 0);
  return {
    name, passed: tests.length - failed.length - skipped.length, failed: failed.length + broken.length, skipped: skipped.length,
    ok: code === 0 && tests.length > 0 && failed.length + skipped.length + broken.length === 0,
    seconds: (Date.now() - start) / 1000, output,
    names: [...failed, ...skipped].map((t) => `${name}: ${t.fullName} (${t.status})`).concat(broken.map((b) => `${name}: ${b.name}: ${b.message}`)),
  };
};

const playwright = (name) => async () => {
  const start = Date.now();
  const file = join(outDir, `${name}.json`);
  const { code, output } = await run([PLAYWRIGHT, 'test', '--project', name, '--reporter=json'], { PLAYWRIGHT_JSON_OUTPUT_NAME: file });
  if (!existsSync(file)) return { name, ok: false, passed: 0, failed: 1, skipped: 0, seconds: (Date.now() - start) / 1000, names: [`${name}: no report`], output };
  const report = JSON.parse(readFileSync(file, 'utf8'));
  const specs = [];
  const walk = (suite) => { suite.specs?.forEach((s) => specs.push(s)); suite.suites?.forEach(walk); };
  report.suites.forEach(walk);
  const status = (s) => s.tests.every((t) => t.status === 'expected') ? 'passed' : s.tests.some((t) => t.status === 'skipped') ? 'skipped' : 'failed';
  const failed = specs.filter((s) => status(s) === 'failed');
  const skipped = specs.filter((s) => status(s) === 'skipped');
  return {
    name, passed: specs.length - failed.length - skipped.length, failed: failed.length + report.errors.length, skipped: skipped.length,
    ok: code === 0 && specs.length > 0 && failed.length + skipped.length + report.errors.length === 0,
    seconds: (Date.now() - start) / 1000, output,
    names: [...failed, ...skipped].map((s) => `${name}: ${s.title} (${status(s)})`).concat(report.errors.map((e) => `${name}: ${e.message}`)),
  };
};

const stages = [
  [
    plain('typecheck', [bin('typescript', 'bin/tsc'), '--noEmit', '-p', '.']),
    plain('lint', [bin('eslint', 'bin/eslint.js'), '.', '--max-warnings', '0']),
    plain('build', [bin('electron-vite', 'bin/electron-vite.js'), 'build']),
    vitest('unit'), vitest('analysis'), vitest('bots'),
  ],
  [playwright('audio')],
  [playwright('e2e')],
  [plain('packaging', [join(root, 'scripts/check-package.mjs')])],
];

const results = [];
for (const stage of stages) {
  for (const r of await Promise.all(stage.map((job) => job()))) {
    results.push(r);
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(10)} ${String(r.passed).padStart(4)} passed  ${r.failed} failed  ${r.skipped} skipped  ${r.seconds.toFixed(1)} s`);
    if (!r.ok && r.names.length === 1 && r.names[0] === r.name) console.log(r.output.split('\n').slice(-25).join('\n'));
  }
}
const bad = results.filter((r) => !r.ok);
const total = (key) => results.reduce((sum, r) => sum + r[key], 0);
console.log(`TOTAL ${total('passed')} passed, ${total('failed')} failed, ${total('skipped')} skipped`);
if (bad.length === 0) console.log('VERIFY: ALL PASS');
else {
  console.log(`VERIFY: FAILED\n${bad.flatMap((r) => r.names.length ? r.names : [r.name]).map((n) => `  - ${n}`).join('\n')}`);
  process.exitCode = 1;
}
