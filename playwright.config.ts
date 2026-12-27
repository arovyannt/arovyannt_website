import { defineConfig, devices } from '@playwright/test';

const WEB_PORT = Number(process.env.PLAYWRIGHT_WEB_PORT ?? 3100);
const ADMIN_PORT = Number(process.env.PLAYWRIGHT_ADMIN_PORT ?? 3101);
const DIST_DIR = process.env.NEXT_DIST_DIR ?? '.next-e2e';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  webServer: [
    {
      command: `npx next start apps/web -H 127.0.0.1 -p ${WEB_PORT}`,
      url: `http://127.0.0.1:${WEB_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ...process.env, NEXT_DIST_DIR: DIST_DIR },
    },
    {
      command: `npx next start apps/admin -H 127.0.0.1 -p ${ADMIN_PORT}`,
      url: `http://127.0.0.1:${ADMIN_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ...process.env, NEXT_DIST_DIR: DIST_DIR },
    },
  ],
});
