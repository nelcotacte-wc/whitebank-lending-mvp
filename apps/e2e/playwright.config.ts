import { defineConfig, type Project } from '@playwright/test';
import { assertLoopback, stackUrls } from './harness/preflight';
import { readRunMode } from './run-mode';
import { DESKTOP_VIEWPORT, PHONE_VIEWPORT } from './viewports';

// A bad E2E_* address stops any run before a browser starts (design D2). With no
// variables set the defaults are localhost, so loading the config never throws.
const urls = stackUrls();
assertLoopback(urls);

// One output folder per run mode, so `pnpm test` or `selfcheck` never wipes the evidence of a
// failing `e2e` run (design D8). The modes are in `run-mode.ts`, where they are linted.
const mode = readRunMode();

const chromium = { browserName: 'chromium' } as const;

const selfcheckProject: Project[] =
  process.env.E2E_SELFCHECK === '1'
    ? [
        {
          // Reuses Paolo Tan's saved session, so it never depends on `setup`: the
          // fresh-stack setup would refuse the used stack it needs.
          name: 'selfcheck',
          testMatch: 'selfcheck/**/*.selfcheck.ts',
          use: { ...chromium, viewport: DESKTOP_VIEWPORT },
        },
      ]
    : [];

export default defineConfig({
  testDir: '.',
  outputDir: `test-results/${mode}`,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: `playwright-report/${mode}`, open: 'never' }],
    // A sibling of the output folder, not inside it: Playwright empties the output
    // folder when a run starts.
    ['json', { outputFile: `test-results/${mode}-results.json` }],
  ],
  use: {
    baseURL: urls.backoffice,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      // Calls the preflight functions directly and never uses `page`, so no browser starts.
      name: 'harness',
      testMatch: 'harness/**/*.harness.ts',
    },
    // The setup steps must run in this order. Playwright orders files within one project
    // alphabetically, which would put auth first, so each step is its own project and
    // each depends on the one before. `setup` is the last step; the journeys depend on it.
    {
      name: 'setup-preflight',
      testMatch: 'setup/preflight.setup.ts',
      use: { ...chromium, viewport: DESKTOP_VIEWPORT },
    },
    {
      name: 'setup-auth',
      testMatch: 'setup/auth.setup.ts',
      dependencies: ['setup-preflight'],
      use: { ...chromium, viewport: DESKTOP_VIEWPORT },
    },
    {
      name: 'setup',
      testMatch: 'setup/fresh-stack.setup.ts',
      dependencies: ['setup-auth'],
      use: { ...chromium, viewport: DESKTOP_VIEWPORT },
    },
    {
      name: 'desktop',
      testMatch: 'journeys/**/*.spec.ts',
      grepInvert: /@phone-only/,
      dependencies: ['setup'],
      use: { ...chromium, viewport: DESKTOP_VIEWPORT },
    },
    {
      name: 'phone',
      testMatch: 'journeys/**/*.spec.ts',
      grepInvert: /@desktop-only/,
      dependencies: ['setup'],
      use: { ...chromium, viewport: PHONE_VIEWPORT },
    },
    ...selfcheckProject,
  ],
});
