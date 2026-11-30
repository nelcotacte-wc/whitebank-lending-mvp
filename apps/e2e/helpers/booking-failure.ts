import { expect, type Locator, type Page } from '@playwright/test';
import { afterHeading, fact, historyTime, section } from './case-page';
import { openCaseTab } from './case-tabs';
import { backToNewest, openCaseList, readAllPages, showOlderCases } from './cases';
import {
  acceptanceHistoryEntry,
  automatedDecisionHistoryEntry,
  bookingSubmittedHistoryEntry,
  CREATION_HISTORY_ENTRIES,
  disbursedHistoryEntry,
  expectHistory,
} from './loan-records';
import { expectCaseStatus, mainArea, mainButton, openDialog, panel, waitUntilHydrated, watchActionRequests } from './main-area';
import { statusNotice } from './notices';
import { ella, marco } from './users';

// The steps of the booking timeout and its safe retry that the shared loan steps (loan-journey.ts) don't cover
// (AIM-10 part 2, journey C): the failure panel, the booking exceptions list, the retry with the same key, and
// the history afterwards. The journey reuses loan-journey.ts's offer, acceptance, submit and check steps with a
// plan that has no screenshot names, so it writes only part 3 screenshots (design D9). Each helper takes the
// expected values from the journey, which takes them from the spec: this file holds no figure. Controls are
// found inside `main`.

const FAILURE_PANEL = 'Booking failed';
const RETRY_FORM = 'Retry booking';
const EXCEPTIONS_TAB = 'Booking exceptions';
const EXCEPTIONS_LIST = 'Booking exceptions, newest first';
const FAILED_NOTICE = 'The booking did not go through. See Booking failed.';

/** The failure panel of a BOOKING_FAILED case: a region named "Booking failed". */
export function failurePanel(page: Page): Locator {
  return panel(page, FAILURE_PANEL);
}

/**
 * Asserts the case reads "Booking failed" with the spec's message, once the check's answer came back:
 * the header's status, the message in the panel's alert, the one attempt with its cause, and who prepared and
 * checked the booking. The failure explanation is the page's one alert (the console-ux notice is a status, not an alert).
 */
export async function expectBookingFailed(
  page: Page,
  expected: { readonly message: string; readonly cause: string; readonly maker: string; readonly checker: string; readonly checkerRole: string },
): Promise<void> {
  await expectCaseStatus(page, 'Booking failed');
  const failed = failurePanel(page);
  await expect(failed).toBeVisible();

  const alerts = mainArea(page).getByRole('alert');
  await expect(alerts).toHaveCount(1);
  await expect(alerts.getByText(expected.message, { exact: true })).toBeVisible();
  await expect(failed.getByRole('alert')).toHaveCount(1);

  await expect(fact(failed, 'Prepared by')).toHaveText(expected.maker);
  await expect(fact(failed, 'Checked by')).toHaveText(expected.checker);

  const attempts = afterHeading(failed, 'Attempts').getByRole('listitem');
  await expect(attempts).toHaveCount(1);
  await expect(attempts.getByText(`Attempt 1: failed, cause ${expected.cause}`, { exact: true })).toBeVisible();
  await expect(attempts.getByText(new RegExp(` · ${expected.checker} \\(${expected.checkerRole}\\)$`))).toBeVisible();
  await expect(historyTime(attempts)).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
}

/** Asserts the status notice "The booking did not go through. See Booking failed." is shown once, beside the one alert. */
export async function expectBookingFailedNotice(page: Page): Promise<void> {
  const notice = statusNotice(page, FAILED_NOTICE);
  await expect(notice).toHaveCount(1);
  await expect(notice).toBeVisible();
  // The failure explanation is the only alert: the notice is a status, so no second alert was added.
  await expect(mainArea(page).getByRole('alert')).toHaveCount(1);
}

/** Asserts the page offers no "Retry booking": the supervisor's page, and a case that is not failed. */
export async function expectNoRetryBooking(page: Page): Promise<void> {
  await expect(mainButton(page, 'Retry booking')).toHaveCount(0);
}

/** Opens "Booking exceptions" from the case list's tabs and waits for the list's heading. */
export async function openBookingExceptions(page: Page): Promise<void> {
  await openCaseList(page);
  await page.getByRole('navigation', { name: 'Case list views', exact: true }).getByRole('link', { name: EXCEPTIONS_TAB, exact: true }).click();
  await expect(mainArea(page).getByRole('heading', { level: 2, name: EXCEPTIONS_TAB, exact: true })).toBeVisible();
}

/** The data rows of the booking exceptions table on the open page (the table shows from 1024 px up). */
function exceptionEntries(page: Page): Locator {
  return mainArea(page)
    .getByRole('table', { name: EXCEPTIONS_LIST, exact: true })
    .getByRole('row')
    .filter({ has: page.getByRole('cell') });
}

/** The row of the booking exceptions table on the open page for this applicant. */
export function exceptionRows(page: Page, applicant: string): Locator {
  return mainArea(page)
    .getByRole('table', { name: EXCEPTIONS_LIST, exact: true })
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: applicant, exact: true }) });
}

/**
 * Follows "Show older cases" on the Booking exceptions tab until the open page holds a row for the applicant, or
 * there is no older page. It stops on the page that has the row, so the row's own assertions run there. Open
 * the tab first. When no page has the row, it ends on the last page and the caller's assertion fails there.
 */
async function showExceptionPageWith(page: Page, applicant: string): Promise<void> {
  const table = mainArea(page).getByRole('table', { name: EXCEPTIONS_LIST, exact: true });
  for (;;) {
    // The list or the page's empty line is drawn with the heading; wait for either before counting rows.
    await expect(table.or(mainArea(page).getByText(/No booking exceptions/))).toBeVisible();
    if ((await exceptionRows(page, applicant).count()) > 0 || (await showOlderCases(page).count()) === 0) {
      return;
    }
    const previousFirst = (await exceptionEntries(page).count()) > 0 ? await exceptionEntries(page).first().textContent() : null;
    const href = await showOlderCases(page).getAttribute('href');
    await showOlderCases(page).click();
    await expect(page).toHaveURL(new RegExp(`${String(href).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    await expect(backToNewest(page)).toBeVisible();
    if (previousFirst !== null) {
      await expect(exceptionEntries(page).first()).not.toHaveText(previousFirst);
    }
  }
}

/** Asserts the case is listed once as "Booking failed" with this cause, and its reference links to the case page. */
export async function expectListedAsBookingFailed(
  page: Page,
  expected: { readonly applicant: string; readonly reference: string; readonly caseUrl: string; readonly cause: string },
): Promise<void> {
  await showExceptionPageWith(page, expected.applicant);
  const row = exceptionRows(page, expected.applicant);
  await expect(row).toHaveCount(1);
  // Columns: Reference, Applicant, Loan, Status, Booking exception, Cause. "Booking failed" is both the
  // status and the exception wording, so each of the last three columns is matched in full by its position.
  const cells = row.getByRole('cell');
  await expect(cells).toHaveCount(6);
  await expect(cells.nth(3)).toHaveText('Booking failed');
  await expect(cells.nth(4)).toHaveText('Booking failed');
  await expect(cells.nth(5)).toHaveText(expected.cause);
  // Neither of the two booked-case wordings: they are only for BOOKED cases.
  await expect(row.getByText('Booked, not yet disbursed')).toHaveCount(0);
  await expect(row.getByText('Booked, payout not started')).toHaveCount(0);
  const link = row.getByRole('link', { name: expected.reference, exact: true });
  await expect(link).toHaveAttribute('href', new URL(expected.caseUrl).pathname);
}

/** Follows the row's reference link to the case page. */
export async function openExceptionLink(page: Page, applicant: string, reference: string, caseUrl: string): Promise<void> {
  await showExceptionPageWith(page, applicant);
  await exceptionRows(page, applicant).getByRole('link', { name: reference, exact: true }).click();
  await expect(page).toHaveURL(caseUrl);
}

/** Asserts the case is not in "Booking exceptions": no row for the applicant and no link to the case. */
export async function expectNotInBookingExceptions(page: Page, applicant: string, reference: string): Promise<void> {
  await openBookingExceptions(page);
  // Every page of the tab: the case is on none of them.
  const counts = await readAllPages(page, exceptionEntries(page), async () => ({
    cells: await mainArea(page).getByRole('cell', { name: applicant, exact: true }).count(),
    links: await mainArea(page).getByRole('link', { name: reference, exact: true }).count(),
  }));
  expect(counts.reduce((sum, each) => sum + each.cells, 0), `rows for ${applicant} in Booking exceptions`).toBe(0);
  expect(counts.reduce((sum, each) => sum + each.links, 0), `links to ${reference} in Booking exceptions`).toBe(0);
}

/**
 * Marco Bautista presses "Retry booking" on the failed case: the confirmation shows the spec's sentence in full
 * and nothing is sent until he confirms. Leaves the confirmation open for the journey to confirm.
 */
export async function pressRetryBooking(page: Page, caseUrl: string, confirmation: string): Promise<void> {
  const requests = watchActionRequests(page);
  await page.goto(caseUrl);
  await expectCaseStatus(page, 'Booking failed');
  await waitUntilHydrated(page, RETRY_FORM);
  await mainButton(page, 'Retry booking').click();

  const dialog = openDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(confirmation, { exact: true })).toBeVisible();
  expect(requests.count(), 'action requests sent before the confirmation').toBe(0);
}

/**
 * The whole history after the safe retry, newest first. Exactly one entry moves the case into "Booked" (the retry's
 * "Booking failed → Booked") and none moves it there from "Booking pending check"; the check's failure and the
 * payout by Marco Bautista sit either side of it, then the earlier entries of the same auto-approved case. Each
 * entry is matched on its move, actor, role and reason in full, and its time is checked to be present.
 */
export async function expectHistoryAfterRetry(
  page: Page,
  expected: {
    readonly failureReason: string;
    readonly bookedReason: string;
    readonly disbursement: { readonly netAmount: string; readonly processingFee: string; readonly payoutReference: string };
    /** The last four digits of the destination, for the booking submit's entry, for example "0405". */
    readonly destinationEnding: string;
    readonly signatureReference: string;
  },
): Promise<void> {
  await openCaseTab(page, 'History');
  const items = section(page, 'History').getByRole('listitem');
  // Only two moves lead into Booked (application-lifecycle's transition table): from Booking failed (the retry)
  // and from Booking pending check (a check that booked). Each is matched in full.
  await expect(items.filter({ has: page.getByText('Booking failed → to Booked', { exact: true }) })).toHaveCount(1);
  await expect(items.filter({ has: page.getByText('Booking pending check → to Booked', { exact: true }) })).toHaveCount(0);

  await expectHistory(page, [
    disbursedHistoryEntry(expected.disbursement, marco),
    { from: 'Booking failed', to: 'Booked', actor: marco.name, role: marco.role, reason: expected.bookedReason },
    { from: 'Booking pending check', to: 'Booking failed', actor: ella.name, role: ella.role, reason: expected.failureReason },
    bookingSubmittedHistoryEntry(expected.destinationEnding),
    acceptanceHistoryEntry('Auto-approved', expected.signatureReference),
    automatedDecisionHistoryEntry('Auto-approved'),
    ...CREATION_HISTORY_ENTRIES,
  ]);
}

/** Asserts no check or retry control is left to press on a disbursed case. */
export async function expectNoBookingActions(page: Page): Promise<void> {
  await expectNoRetryBooking(page);
  await expect(mainButton(page, 'Check, book and disburse')).toHaveCount(0);
}
