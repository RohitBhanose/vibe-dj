import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';

export const ROOT = resolve(import.meta.dirname, '../..');

export interface Running { app: ElectronApplication; page: Page; dataDir: string; errors: string[] }

/** Launch the built app with its data kept inside the project. */
export async function launch(options: { dataDir?: string; page?: string; env?: Record<string, string> } = {}): Promise<Running> {
  mkdirSync(join(ROOT, '.tmp/data'), { recursive: true });
  const dataDir = options.dataDir ?? mkdtempSync(join(ROOT, '.tmp/data/run-'));
  const app = await _electron.launch({
    args: [ROOT],
    env: { ...(process.env as Record<string, string>), VIBE_DJ_DATA: dataDir, VIBE_DJ_PAGE: options.page ?? 'index.html', ...options.env },
  });
  const page = await app.firstWindow();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForLoadState('domcontentloaded');
  return { app, page, dataDir, errors };
}
