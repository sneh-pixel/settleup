import { defineConfig, devices } from '@playwright/test';

const PORT = 3123;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // Fresh in-memory database for every run: tests never depend on leftover data.
    command: 'node --disable-warning=ExperimentalWarning src/server.js',
    env: { PORT: String(PORT), DB_PATH: ':memory:' },
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
  },
});
