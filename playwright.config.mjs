// E2E tests run against the built static site (run `npm run build` first; `npm run test:e2e` does both).
import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const JOURNEY_PORT = 4174;

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.mjs',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'off',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: `node scripts/serve-local-preview.mjs dist`,
      env: { PORT: String(PORT) },
      url: `http://127.0.0.1:${PORT}/`,
      reuseExistingServer: !process.env.CI,
    },
    {
      // The donation journeys (T-106) need checkout switched on, so they have a build of their own, never deployed.
      command: 'node tests/e2e/journey-site.mjs',
      env: { PORT: String(JOURNEY_PORT) },
      url: `http://127.0.0.1:${JOURNEY_PORT}/`,
      timeout: 180_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
