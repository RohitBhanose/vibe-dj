// Builds the installer and the portable app into release/. Everything it downloads stays in .cache/ inside the project.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { root } from './root.mjs';

const run = (args) => {
  const { status } = spawnSync(process.execPath, args, {
    cwd: root, stdio: 'inherit',
    env: { ...process.env, ELECTRON_BUILDER_CACHE: join(root, '.cache/electron-builder'), CSC_IDENTITY_AUTO_DISCOVERY: 'false', npm_config_cache: join(root, '.cache/npm') },
  });
  if (status !== 0) process.exit(status ?? 1);
};
run([join(root, 'node_modules/electron-vite/bin/electron-vite.js'), 'build']);
run([join(root, 'node_modules/electron-builder/cli.js'), '--win', '--publish', 'never']);
