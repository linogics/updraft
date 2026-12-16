import { defineConfig, devices } from '@playwright/test';

// UI tests run against the production build, like the deployed static site.
export default defineConfig({
  testDir: 'e2e',
  // Timing runs only via `npm run bench:ui`.
  testIgnore: process.env.PERF ? undefined : /perf\.spec\.ts/,
  fullyParallel: true,
  // More than one worker on the CI runner contends for the CPU. Locally the default stays.
  workers: process.env.CI ? 1 : undefined,
  retries: process.env.CI ? 1 : 0,
  // CI: list prints per-test durations, html feeds the playwright-report artifact.
  reporter: process.env.CI ? [['list'], ['html']] : undefined,
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    // Menus and popovers then open in place, a click cannot land while they still move.
    reducedMotion: 'reduce'
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000
  }
});
