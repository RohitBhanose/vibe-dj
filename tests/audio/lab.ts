import { test as base, type ElectronApplication, type Page } from '@playwright/test';
import type { Scenarios } from '@/ui/lab';
import { launch } from '../e2e/harness';

type Args<K extends keyof Scenarios> = Parameters<Scenarios[K]>[0];
type Result<K extends keyof Scenarios> = Awaited<ReturnType<Scenarios[K]>>;
export type Lab = <K extends keyof Scenarios>(name: K, options?: Args<K>) => Promise<Result<K>>;

/** One lab window per worker, reused by its tests. */
export const test = base.extend<object, { lab: Lab }>({
  lab: [async ({}, use) => { // eslint-disable-line no-empty-pattern
    const { app, page }: { app: ElectronApplication; page: Page } = await launch({ page: 'lab.html' });
    await page.waitForSelector('body[data-ready=yes]');
    const lab: Lab = (name, options) => page.evaluate(
      ([n, o]) => (window.lab[n as keyof Scenarios] as (x?: unknown) => Promise<unknown>)(o ?? undefined),
      [name, options ?? null] as const,
    ) as Promise<never>;
    await use(lab);
    await app.close();
  }, { scope: 'worker' }],
});
export { expect } from '@playwright/test';
