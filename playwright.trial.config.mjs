// T-116: read-only browser tests of the deployed trial site (docs/TRIAL-SITE-TESTS.md). Never run by `npm run test:e2e`.
//   npm run test:trial              against https://mwt-website-test.pages.dev (Deploy Trial Site does this)
//   npm run test:trial:rehearsal    the same tests with the pages of a local build (dist/), before merging
import { defineConfig, devices } from '@playwright/test';
import { rehearsing } from './tests/trial/trial-site.mjs';

export default defineConfig({
  testDir: 'tests/trial',
  testMatch: '**/*.spec.mjs',
  globalSetup: './tests/trial/wait-for-deploy.mjs',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: true, // something sent only now and then still fails; the retry shows whether it happens every time
  workers: 4,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: { trace: 'off', serviceWorkers: 'block' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  ...(rehearsing && {
    webServer: { command: 'node scripts/serve-local-preview.mjs dist', env: { PORT: '4175' }, url: 'http://127.0.0.1:4175/', reuseExistingServer: false },
  }),
});
