import { expect, type Locator, type Page } from '@playwright/test';

/** The case list shows a table from this width up and a list of cards below it. */
const TABLE_MIN_WIDTH = 768;

/** The accessible name of the case list's table and of its list of cards. */
export const CASE_LIST_NAME = 'Cases, newest first';

/** How many times `expectCaseCountTwice` reads the list. */
const READINGS = 2;

/** Opens the case list and waits for its heading. */
export async function openCaseList(page: Page): Promise<void> {
  await page.goto('/cases');
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
}

/**
 * Every case on the open case list: the data rows of the table (the header row has no cells) at
 * 768 px and up, the items of the "Cases, newest first" list below that. Empty when the page
 * shows the empty state instead. Open the case list first.
 */
export function caseEntries(page: Page): Locator {
  const width = page.viewportSize()?.width;
  if (width === undefined) {
    throw new Error('The case list helpers need a page with a viewport size.');
  }
  return width >= TABLE_MIN_WIDTH
    ? page
        .getByRole('table', { name: CASE_LIST_NAME })
        .getByRole('row')
        .filter({ has: page.getByRole('cell') })
    : page.getByRole('list', { name: CASE_LIST_NAME }).getByRole('listitem');
}

/** How many cases the open case list shows right now. This is the one way cases are counted. */
export async function countCases(page: Page): Promise<number> {
  return caseEntries(page).count();
}

/** The case list entries for an applicant. Open the case list first. */
export function caseRows(page: Page, applicant: string): Locator {
  return caseEntries(page).filter({ hasText: applicant });
}

/**
 * Opens the case list and asserts the applicant has `expected` entries, then opens it again and
 * asserts the same, so a count that was only right once (a cached or half-rendered page) fails.
 */
export async function expectCaseCountTwice(page: Page, applicant: string, expected: number): Promise<void> {
  for (let reading = 0; reading < READINGS; reading += 1) {
    await openCaseList(page);
    await expect(caseRows(page, applicant)).toHaveCount(expected);
  }
}

/**
 * Guards a journey that continues another file's case (AIM-10 part 2, design D2): opens the case list and asserts,
 * with retrying assertions, that the applicant has exactly these cases, each in exactly this status (the status
 * pill's full text). If not, the failure message names the journey that should have left the cases that way, and the
 * journey never works around the state. `statuses` has one entry per case, for example `['Disbursed', 'Disbursed']`.
 */
export async function expectApplicantState(
  page: Page,
  applicant: string,
  statuses: readonly string[],
  leftBy: string,
): Promise<void> {
  const message =
    `${applicant} should have ${String(statuses.length)} case(s) on the case list (${statuses.join(', ')}), but does not: ` +
    `${leftBy} did not leave it that way, or a journey already ran on this stack. Fix that failure first, or start from a fresh stack.`;
  await openCaseList(page);
  const rows = caseRows(page, applicant);
  await expect(rows, message).toHaveCount(statuses.length);
  for (const status of new Set(statuses)) {
    const expected = statuses.filter((each) => each === status).length;
    await expect(rows.filter({ has: page.getByText(status, { exact: true }) }), message).toHaveCount(expected);
  }
}

/**
 * The address of the applicant's one case, read from its reference link on the open case list. Call it after
 * `expectApplicantState` has asserted the applicant has exactly one case.
 */
export async function applicantCaseAddress(page: Page, applicant: string): Promise<string> {
  const href = await caseRows(page, applicant).getByRole('link', { name: /^APP-/ }).getAttribute('href');
  if (href === null) {
    throw new Error(`${applicant}'s row on the case list has no link to the case.`);
  }
  return new URL(href, page.url()).href;
}
