import { expect, type Page } from '@playwright/test';
import { countCases } from '../helpers/cases';
import { E2E_RESET_COMMAND, stackUrls } from './preflight';

// The loan officer's empty state, as the staff console words it. Asserted as a literal
// so a wrong label in the app fails the check instead of passing with it.
const LOAN_OFFICER_EMPTY_STATE = 'No applications yet. Start one with "New application".';

/** How long the case list heading may take to show, and then the empty state. */
const CASE_LIST_LOAD_TIMEOUT_MS = 10_000;
const EMPTY_STATE_TIMEOUT_MS = 5000;

/** Where the staff console sends a browser whose session is missing, expired or ended. */
const SIGNED_OUT_PATHS: readonly string[] = ['/sign-in', '/session/end'];

/**
 * The page must belong to a signed-in loan officer. Opens the case list and expects the
 * empty state. Changes nothing. Tells three failures apart:
 * - the saved session is not valid (sign-in page): rerun setup-auth
 * - the case list did not load: names the address
 * - the list holds cases: names the command that resets the stack
 */
export async function assertFreshStack(page: Page, backofficeUrl: string = stackUrls().backoffice): Promise<void> {
  const address = new URL('/cases', backofficeUrl).toString();
  await page.goto(address);

  const { pathname } = new URL(page.url());
  if (SIGNED_OUT_PATHS.some((signedOut) => pathname.startsWith(signedOut))) {
    throw new Error('The saved session is not valid; rerun the setup-auth project');
  }

  try {
    await expect(page.getByRole('heading', { level: 1, name: 'Cases', exact: true })).toBeVisible({
      timeout: CASE_LIST_LOAD_TIMEOUT_MS,
    });
  } catch (cause) {
    throw new Error(`The case list did not load at ${address}`, { cause });
  }

  const cases = await countCases(page);
  if (cases > 0) {
    throw new Error(
      `The stack must be freshly seeded: the case list holds ${String(cases)} application(s) from an earlier run. Reset it from the repository root, then start it again:\n${E2E_RESET_COMMAND}`,
    );
  }

  try {
    await expect(page.getByRole('status').filter({ hasText: LOAN_OFFICER_EMPTY_STATE })).toBeVisible({
      timeout: EMPTY_STATE_TIMEOUT_MS,
    });
  } catch (cause) {
    throw new Error('The case list shows neither cases nor the expected empty state', { cause });
  }
}
