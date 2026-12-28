import { defineConfig, devices } from '@playwright/test';

const ADDRESS = 'http://localhost:4183';

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: ADDRESS, launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined } },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  // The built page, so that its content policy is tested too.
  webServer: { command: 'npx vite preview --port 4183 --strictPort', url: ADDRESS },
});
