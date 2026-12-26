// Prepares stem separation: a Python environment in python/.venv and the model in python/models. About 6 GB on disk.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { root } from './root.mjs';

const python = join(root, 'python');
const run = (command, args, env = {}) => {
  const { status, error } = spawnSync(command, args, { cwd: python, stdio: 'inherit', env: { ...process.env, ...env } });
  if (error || status !== 0) {
    console.error(error ? `${command} was not found. Install uv from https://docs.astral.sh/uv/ and run this again.` : `${command} stopped with an error.`);
    console.error('VIBE DJ still works without this. It uses the rough split for stems instead.');
    process.exit(1);
  }
};
run('uv', ['sync', '--frozen'], { UV_CACHE_DIR: join(python, '.uv-cache') });
run(join(python, '.venv/Scripts/python.exe'), ['-c', "from demucs.pretrained import get_model; get_model('htdemucs'); print('The model is ready.')"], { HF_HOME: join(python, 'models') });
