import { defineConfig, devices } from '@playwright/test'

// Isi BASE_URL untuk mengetes server yang sudah jalan, misalnya `npm run dev`.
const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:3418'

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  // Tiap worker membuka satu Chrome dengan peta di dalamnya. Lebih dari dua memberatkan laptop.
  workers: 2,
  forbidOnly: !!process.env.CI,
  timeout: 20_000,
  expect: { timeout: 8_000 },
  reporter: 'list',
  use: { baseURL, channel: 'chrome', locale: 'id-ID', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } }, testIgnore: /hp\.spec/ },
    { name: 'hp', use: { ...devices['Pixel 7'], channel: 'chrome' }, testIgnore: /desktop\.spec/ },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npm run build && npm run preview -- --port 3418 --host 127.0.0.1',
        url: baseURL,
        timeout: 120_000,
        reuseExistingServer: false,
      },
})
