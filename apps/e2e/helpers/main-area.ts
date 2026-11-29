import { expect, type Locator, type Page } from '@playwright/test';
import { caseHeader } from './case-page';

// Locators scoped to the page's `main` (AIM-10 part 2, design D7). Every in-page button, region and
// notice of the loan journeys is found here, so a sidebar link or button with the same name (AIM-28
// task 6.2) can never be the one that is clicked. Nothing here holds a figure or a sentence.

/** The page's main area. */
export function mainArea(page: Page): Locator {
  return page.getByRole('main');
}

/** A named section of the case page (a panel such as "Offer" or "Booking"), found inside `main`. */
export function panel(page: Page, name: string): Locator {
  return mainArea(page).getByRole('region', { name, exact: true });
}

/** A button of the page, found inside `main` by its accessible name, in full. */
export function mainButton(page: Page, name: string): Locator {
  return mainArea(page).getByRole('button', { name, exact: true });
}

/** The one confirmation dialog that is open. A closed `<dialog>` has no role in the accessibility tree. */
export function openDialog(page: Page): Locator {
  return page.getByRole('dialog');
}

/** The dialog's confirm button. The panels word it "Confirm …"; the journeys never assert which. */
export function confirmButton(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: /^Confirm/ });
}

/** How long a form may take to hydrate. */
const HYDRATION_TIMEOUT_MS = 15_000;

/**
 * Waits until React has taken over the named form inside `main`, so a click or typed value is not lost.
 *
 * The sign: React stores a `__reactProps$<id>` property on a DOM node when it hydrates the node (the same
 * sign `application.ts` uses). Before that only the server's HTML is on screen, and a typed destination or
 * a click on a `type="button"` action does nothing. Never retried: this only waits.
 * MISSING HOOK: the booking, check and acceptance forms (apps/backoffice, frontend-dev lane) could set a
 * `data-ready` attribute, or stay disabled, until hydrated. Until then this stays.
 */
export async function waitUntilHydrated(page: Page, target: string | Locator): Promise<void> {
  // A string names a form inside `main`; a locator is any other element React hydrates (the admin console's service card).
  const form = typeof target === 'string' ? mainArea(page).getByRole('form', { name: target, exact: true }) : target;
  const what = typeof target === 'string' ? `The "${target}" form` : `The element ${String(target)}`;
  await expect(form).toBeVisible();
  await expect
    .poll(() => form.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps$'))), {
      timeout: HYDRATION_TIMEOUT_MS,
      message: `${what} never hydrated: React did not take over it in ${String(HYDRATION_TIMEOUT_MS)} ms.`,
    })
    .toBe(true);
}

/** Counts the Server Action requests (a POST carrying a `Next-Action` header) the page sends from now on. */
export interface ActionRequests {
  /** How many action requests the page has sent since `watchActionRequests`. */
  readonly count: () => number;
}

/**
 * Starts counting the Server Action requests of the page, so a journey can assert that nothing was sent
 * while a confirmation is open. Page loads and route prefetches are GETs and are not counted.
 */
export function watchActionRequests(page: Page): ActionRequests {
  let sent = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action'] !== undefined) {
      sent += 1;
    }
  });
  return { count: () => sent };
}

/** Asserts the case's status as the header's pill reads it, for example "Offer accepted" (the full label). */
export async function expectCaseStatus(page: Page, label: string): Promise<void> {
  await expect(caseHeader(page).getByText(label, { exact: true })).toHaveCount(1);
  await expect(caseHeader(page).getByText(label, { exact: true })).toBeVisible();
}
