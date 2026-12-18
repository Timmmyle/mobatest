import { defineConfig, devices } from '@playwright/test';

const CLIENT_URL = 'http://localhost:5173';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1, // all specs join the same default room: run serially so tests do not see each other's heroes
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: CLIENT_URL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Playwright starts (and stops) both dev servers itself.
  webServer: [
    {
      command: 'npm run dev -w @rift/server',
      url: 'http://localhost:2567/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'npm run dev -w @rift/client',
      url: CLIENT_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
