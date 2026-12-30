import { defineConfig, devices } from '@playwright/test';

const ADDRESS = 'http://localhost:4183';

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: ADDRESS },
  projects: [
    // Chrome lets a page copy when somebody clicks on it. The small Chromium that Playwright brings has to be told to.
    { name: 'chromium', use: { ...devices['Desktop Chrome'], permissions: ['clipboard-write'], launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined } } },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    // The engine of Safari.
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
  // The built page, so that its content policy is tested too.
  webServer: { command: 'npx vite preview --port 4183 --strictPort', url: ADDRESS },
});
