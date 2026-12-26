// The project folder in its canonical spelling. Vitest loads itself twice, and fails, when Windows
// reports the drive letter in lower case.
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

const real = realpathSync.native(resolve(import.meta.dirname, '..'));
export const root = real[0].toUpperCase() + real.slice(1);
