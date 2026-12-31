import { cpSync, existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import type { App } from '@/ui/app';

export const ROOT = resolve(import.meta.dirname, '../..');
export const SEED = join(ROOT, '.tmp/seed');
export const SHOTS = join(ROOT, '.tmp/screens');
declare global { interface Window { app: App } }

export interface Running { app: ElectronApplication; page: Page; dataDir: string; errors: string[] }
export interface LaunchOptions {
  dataDir?: string;
  page?: string;
  env?: Record<string, string>;
  /** Start with the practice tracks already prepared, as on every start but the first. Default true. */
  seeded?: boolean;
  size?: [number, number];
  /** Extra switches for Chromium, such as a pretend microphone. */
  args?: string[];
  /** Where to begin. The full desk by default, reached with its button on the map. */
  at?: 'desk' | 'map';
}

/** From the map to the desk with every control. */
export async function openDesk(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Full desk' }).click();
  await page.waitForSelector('main.desk');
}

/** Buttons that only exist while an editor is open. `07-editors` presses each of them, and checks that it left none out. */
export const IN_EDITORS = /^(grid|pad|plan|beat)-(?!open$)|^(grid-open|record|mic)$|^\d\.beat$/;

/** Launch the built app with its data kept inside the project. Nothing is heard and no window comes to the front, while the audio still runs and is measured. VIBE_DJ_LOUD=1 makes it heard. */
export async function launch(options: LaunchOptions = {}): Promise<Running> {
  mkdirSync(join(ROOT, '.tmp/data'), { recursive: true });
  const dataDir = options.dataDir ?? mkdtempSync(join(ROOT, '.tmp/data/run-'));
  if (!options.dataDir && (options.seeded ?? true) && !options.page && existsSync(SEED)) cpSync(SEED, dataDir, { recursive: true });
  const [width, height] = options.size ?? [1536, 816];
  const loud = process.env.VIBE_DJ_LOUD === '1';
  const app = await _electron.launch({
    args: [...loud ? [] : ['--mute-audio'], ...options.args ?? [], ROOT],
    env: { ...(process.env as Record<string, string>), VIBE_DJ_DATA: dataDir, VIBE_DJ_PAGE: options.page ?? 'index.html', VIBE_DJ_TEST: '1', ...loud ? {} : { VIBE_DJ_QUIET: '1' }, VIBE_DJ_SIZE: `${width}x${height}`, ...options.env },
  });
  const page = await app.firstWindow();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForLoadState('domcontentloaded');
  if (!options.page) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => Boolean(window.app));
    if ((options.at ?? 'desk') === 'desk') await openDesk(page);
  }
  return { app, page, dataDir, errors };
}

/** All practice tracks composed and analysed. */
export const prepared = (page: Page): Promise<unknown> => page.waitForFunction(() => {
  const { library } = window.app;
  const tracks = [...library.tracks.values()].filter((t) => t.source.startsWith('practice:'));
  return tracks.length === 12 && tracks.every((t) => t.analysis) && !library.busy;
}, null, { timeout: 60_000 });

export async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  const size = page.viewportSize();
  await page.screenshot({ path: join(SHOTS, `${name}-${size?.width}x${size?.height}.png`) });
}

export { expect };
