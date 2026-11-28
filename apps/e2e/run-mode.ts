// The run mode picks the output folders (design D8), so one kind of run never empties the
// evidence of another. It lives here, not in `playwright.config.ts`, because the root ESLint
// config ignores `*.config.*` files and this logic should be linted.

/**
 * `harness`, `e2e` and `selfcheck` are set by the package scripts. `adhoc` is a run by hand.
 * `probe` is for harness tests that spawn Playwright, so a spawned run never empties the
 * `adhoc` or `e2e` folders.
 */
export const RUN_MODES = ['harness', 'e2e', 'selfcheck', 'adhoc', 'probe'] as const;

export type RunMode = (typeof RUN_MODES)[number];

const DEFAULT_RUN_MODE: RunMode = 'adhoc';

/** The mode from `E2E_RUN`. Unset means `adhoc`; any other unknown value throws. */
export function readRunMode(env: NodeJS.ProcessEnv = process.env): RunMode {
  const requested = env.E2E_RUN;
  if (requested === undefined) {
    return DEFAULT_RUN_MODE;
  }
  const mode = RUN_MODES.find((candidate): candidate is RunMode => candidate === requested);
  if (mode === undefined) {
    throw new Error(`E2E_RUN must be one of ${RUN_MODES.join(', ')}.`);
  }
  return mode;
}
