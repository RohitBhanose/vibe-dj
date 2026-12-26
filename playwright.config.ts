import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  outputDir: '.tmp/playwright',
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  projects: [
    { name: 'audio', testDir: 'tests/audio', timeout: 90000, workers: 6, fullyParallel: true },
    { name: 'seed', testDir: 'tests/e2e', testMatch: 'seed.setup.ts', timeout: 90000 },
    { name: 'e2e', dependencies: ['seed'], testDir: 'tests/e2e', timeout: 120000, workers: 2, fullyParallel: false },
  ],
});
