import { defineConfig, devices } from '@playwright/test';

const WEB_PORT = 3000;
const ADMIN_PORT = 3001;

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
      name: 'desktop-chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: `npm run start --workspace=@arovyannt/web -- -p ${WEB_PORT}`,
      url: `http://127.0.0.1:${WEB_PORT}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: `npm run start --workspace=@arovyannt/admin -- -p ${ADMIN_PORT}`,
      url: `http://127.0.0.1:${ADMIN_PORT}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
