import { expect, type Locator, type Page } from '@playwright/test';

/** The case list shows a table from this width up and a list of cards below it. */
const TABLE_MIN_WIDTH = 1024;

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
 * 1024 px and up, the items of the "Cases, newest first" list below that. Empty when the page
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

/** The navigation under the case list (the table and the phone cards) that holds the paging links. */
export function casePages(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Case pages', exact: true });
}

/** The link to the next, older page of cases. Absent on the last page. */
export function showOlderCases(page: Page): Locator {
  return casePages(page).getByRole('link', { name: 'Show older cases', exact: true });
}

/** The link back to the first page. Absent on the first page. */
export function backToNewest(page: Page): Locator {
  return casePages(page).getByRole('link', { name: 'Back to newest', exact: true });
}

/**
 * Reads a paged list. Runs `read` on the page that is open, then follows "Show older cases" (the link in the
 * navigation "Case pages", on the table's or the phone list's pages alike) until it is gone, and `read`s each page.
 * Returns what every page gave, newest page first. After a click it waits for the new page: the address changes to
 * the link's address and the first entry is no longer the previous page's first entry. When it followed any link
 * it finishes with "Back to newest", so the first page is open again. With one page it does nothing else than
 * `read`. Open the first page of the list before calling. `entries` is the list's entries on the open page.
 */
export async function readAllPages<T>(page: Page, entries: Locator, read: () => Promise<T>): Promise<T[]> {
  const pages: T[] = [await read()];
  let followed = false;
  for (;;) {
    const older = showOlderCases(page);
    // A page that has a next page shows the link with the list; one that has none shows no link.
    // Wait for the navigation to settle only through the page's own entries or empty state: callers
    // have already waited for the list (heading or table) before reading.
    if ((await older.count()) === 0) {
      break;
    }
    const href = await older.getAttribute('href');
    if (href === null) {
      throw new Error('"Show older cases" has no address.');
    }
    const previousFirst = (await entries.count()) > 0 ? await entries.first().textContent() : null;
    await older.click();
    await expect(page).toHaveURL(new RegExp(`${escapeForRegExp(href)}$`));
    await expect(backToNewest(page)).toBeVisible();
    if (previousFirst !== null) {
      await expect(entries.first()).not.toHaveText(previousFirst);
    }
    followed = true;
    pages.push(await read());
  }
  if (followed) {
    await backToNewest(page).click();
    await expect(page).not.toHaveURL(/[?&]cursor=/);
    await expect(backToNewest(page)).toHaveCount(0);
  }
  return pages;
}

function escapeForRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * How many cases the case list holds, counted across its pages. This is the one way cases are counted. Open
 * the first page of the case list first; it is open again when this returns.
 */
export async function countCases(page: Page): Promise<number> {
  const counts = await readAllPages(page, caseEntries(page), () => caseEntries(page).count());
  return counts.reduce((total, each) => total + each, 0);
}

/**
 * The case list entries for an applicant on the open page only. To count or find an applicant's cases across
 * pages, use `countApplicantCases`, `expectCaseCountTwice` or `expectApplicantState`.
 */
export function caseRows(page: Page, applicant: string): Locator {
  return caseEntries(page).filter({ hasText: applicant });
}

/** How many cases the applicant has, counted across the pages of the open case list. Open the first page first. */
export async function countApplicantCases(page: Page, applicant: string): Promise<number> {
  const counts = await readAllPages(page, caseEntries(page), () => caseRows(page, applicant).count());
  return counts.reduce((total, each) => total + each, 0);
}

/**
 * The reference of the applicant's newest case (the first of the applicant's entries from the newest page that has
 * one), read from its link. Open the first page of the case list first.
 */
export async function newestCaseReference(page: Page, applicant: string): Promise<string | null> {
  const found = await readAllPages(page, caseEntries(page), async () => {
    const rows = caseRows(page, applicant);
    return (await rows.count()) > 0 ? rows.first().getByRole('link', { name: /^APP-/ }).innerText() : null;
  });
  return found.find((reference) => reference !== null) ?? null;
}

/**
 * Opens the case list and asserts the applicant has `expected` entries, then opens it again and
 * asserts the same, so a count that was only right once (a cached or half-rendered page) fails.
 */
export async function expectCaseCountTwice(page: Page, applicant: string, expected: number): Promise<void> {
  for (let reading = 0; reading < READINGS; reading += 1) {
    // Each attempt opens the list again and counts across its pages, so a count that is wrong while a page is
    // still rendering is retried like the single-page assertion was.
    await expect
      .poll(async () => {
        await openCaseList(page);
        return countApplicantCases(page, applicant);
      })
      .toBe(expected);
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
  // The whole state is read across the pages and compared: the total, then each status's share.
  const expectedState = {
    total: statuses.length,
    byStatus: Object.fromEntries([...new Set(statuses)].map((status) => [status, statuses.filter((each) => each === status).length])),
  };
  await expect
    .poll(async () => {
      await openCaseList(page);
      const pages = await readAllPages(page, caseEntries(page), async () => {
        const rows = caseRows(page, applicant);
        const byStatus: Record<string, number> = {};
        for (const status of new Set(statuses)) {
          byStatus[status] = await rows.filter({ has: page.getByText(status, { exact: true }) }).count();
        }
        return { total: await rows.count(), byStatus };
      });
      const byStatus: Record<string, number> = {};
      for (const status of new Set(statuses)) {
        byStatus[status] = pages.reduce((sum, each) => sum + (each.byStatus[status] ?? 0), 0);
      }
      return { total: pages.reduce((sum, each) => sum + each.total, 0), byStatus };
    }, { message })
    .toEqual(expectedState);
}

/**
 * The address of the applicant's one case, read from its reference link on the case list, across its pages. It
 * opens the first page itself and leaves it open. Call it after
 * `expectApplicantState` has asserted the applicant has exactly one case.
 */
export async function applicantCaseAddress(page: Page, applicant: string): Promise<string> {
  await openCaseList(page);
  const hrefs = (
    await readAllPages(page, caseEntries(page), async () => {
      const links = caseRows(page, applicant).getByRole('link', { name: /^APP-/ });
      return Promise.all((await links.all()).map((link) => link.getAttribute('href')));
    })
  ).flat();
  const [href, ...others] = hrefs;
  if (href === undefined || href === null || others.length > 0) {
    throw new Error(`${applicant} should have exactly one case with a link on the case list, found ${String(hrefs.length)}.`);
  }
  return new URL(href, page.url()).href;
}
