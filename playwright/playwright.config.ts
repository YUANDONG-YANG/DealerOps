import { defineConfig, devices } from '@playwright/test';
import { env } from './support/env';

// The app under test is the private stack from scripts/e2e-stack.sh (`npm test` starts it).
export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  // Six of the eight logical cores; the remaining two stay free for core, the gateway and Vite.
  workers: process.env.CI ? undefined : 6,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL: env.webUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /global\.setup\.ts/ },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
      testIgnore: /\.platform\.spec\.ts$/,
      grepInvert: /@serial/,
    },
    // Tests that need a real AI verdict, such as the COMM-12 refusals: under the parallel run the AI
    // provider rate-limits and the app falls back to its no-AI path, so they run after it, one at a time.
    {
      name: 'serial',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['chromium'],
      testIgnore: /\.platform\.spec\.ts$/,
      grep: /@serial/,
      workers: 1,
      fullyParallel: false,
    },
    // Specs that change platform-wide configuration, such as the ad compliance rules: every rule
    // change makes all earlier ad checks stale, so they run after the parallel specs instead of
    // racing their check → Ready flows, and one at a time. Run one alone with `--no-deps`.
    {
      name: 'platform',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['chromium'],
      testMatch: /\.platform\.spec\.ts$/,
      // One worker, tests in order: two rule specs running at once would change each other's rules.
      workers: 1,
      fullyParallel: false,
    },
  ],
});
