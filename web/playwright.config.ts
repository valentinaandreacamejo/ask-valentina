import { defineConfig, devices } from '@playwright/test';

/** The only thing needed from Node: not worth adding its types. */
declare const process: { env: Record<string, string | undefined> };

const isCI = Boolean(process.env['CI']);

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4300', trace: 'on-first-retry' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'node e2e/fake-api.mjs',
      url: 'http://localhost:3100/log',
      reuseExistingServer: false,
    },
    {
      command: 'npm start -- --configuration e2e',
      url: 'http://localhost:4300',
      reuseExistingServer: false,
    },
  ],
});
