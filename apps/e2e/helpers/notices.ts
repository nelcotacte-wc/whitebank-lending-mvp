import { expect, type Locator, type Page } from '@playwright/test';
import { mainArea } from './main-area';

// The status notice at the top of the case panels (aim-28-29-ui-ux-hardening, console-ux). It is a
// `role="status"` inside `main`, and a refusal never adds a `role="alert"` notice. The journeys pass the
// spec's sentence (or, for a generated reference, a pattern anchored at both ends) and it is matched in full.

/** The status notice after a loan officer's recommendation is confirmed (referral-recommendation, console-ux). */
export const RECOMMENDED_NOTICE = 'Recommendation sent. An approver decides next.';

/** The status notice with this text inside `main`: a string matches in full, a pattern must anchor itself. */
export function statusNotice(page: Page, text: string | RegExp): Locator {
  return mainArea(page).getByRole('status').getByText(text, { exact: typeof text === 'string' });
}

/** Asserts no `role="alert"` sits inside `main` (Next's route announcer is an alert outside it). */
export async function expectNoAlert(page: Page): Promise<void> {
  await expect(mainArea(page).getByRole('alert')).toHaveCount(0);
}

/**
 * Asserts the page shows exactly one status notice with this text, and that no alert was added beside it.
 * Returns the notice's text, so a journey can read a generated value (a loan account number) from it.
 */
export async function expectStatusNotice(page: Page, text: string | RegExp): Promise<string> {
  const notice = statusNotice(page, text);
  await expect(notice).toHaveCount(1);
  await expect(notice).toBeVisible();
  await expectNoAlert(page);
  const shown = (await notice.textContent())?.trim();
  if (shown === undefined || shown === '') {
    throw new Error(`The status notice that matched ${String(text)} on ${page.url()} has no text.`);
  }
  return shown;
}

/**
 * Asserts no status notice shows any text at all inside `main`: the page's one polite region stays empty,
 * as after a refused action (console-ux, "Refused action shows no notice").
 */
export async function expectNoStatusNoticeAtAll(page: Page): Promise<void> {
  await expect(mainArea(page).getByRole('status').filter({ hasText: /\S/ })).toHaveCount(0);
}

/** Asserts the page shows no status notice with this text: a refused action adds none. */
export async function expectNoStatusNotice(page: Page, text: string | RegExp): Promise<void> {
  await expect(statusNotice(page, text)).toHaveCount(0);
}
