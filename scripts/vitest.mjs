// Usage: node scripts/vitest.mjs <project> [vitest arguments]
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { root } from './root.mjs';

const [project, ...rest] = process.argv.slice(2);
const child = spawn(process.execPath, [join(root, 'node_modules/vitest/vitest.mjs'), 'run', '--project', project, ...rest], { cwd: root, stdio: 'inherit' });
child.on('close', (code) => { process.exitCode = code ?? 1; });
