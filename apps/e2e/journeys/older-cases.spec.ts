import { expect, test } from '../fixtures';
import { backToNewest, caseEntries, countCases, openCaseList, showOlderCases } from '../helpers/cases';
import { screenshotEvidence } from '../helpers/evidence';
import { paolo } from '../helpers/users';

// "Older cases in the browser" (browser-journeys, AIM-34). Desktop only, at 1280 px, with Paolo Tan's saved
// session (the `as` fixture opens it; nothing signs in).
//
// The journey creates no case. It needs more than 20 cases on the stack, which the case-creating journeys leave
// behind, so it must run after them. Playwright runs the files of a project in alphabetical order, which would put
// this file before `outcomes`, `referred-case`, `scored-case` and the rest. A file with its own worker-level
// `test.use` option is scheduled after the others (README, "Journey order and applicants"), so this file sets
// `trace` to the value the config already has: nothing changes for the run except where the file is placed.
// Because the placement is the runner's, the journey never skips: it reads how many cases the stack holds and
// asserts the link is there exactly when that is more than a page (20), then follows it when it is.
test.use({ trace: 'retain-on-failure' });

/** The case list's page size. */
const PAGE_SIZE = 20;

test('older cases are shown on a second page and "Back to newest" returns to the newest 20 @desktop-only', async ({ as }) => {
  const { page } = await as(paolo);

  // The total, counted across the pages (it ends on the first page again).
  await openCaseList(page);
  const total = await countCases(page);
  expect(total, 'the stack holds the cases the earlier journeys created').toBeGreaterThan(0);
  await expect(page).not.toHaveURL(/cursor=/);

  const firstPageSize = Math.min(total, PAGE_SIZE);
  await expect(caseEntries(page)).toHaveCount(firstPageSize);
  await expect(backToNewest(page)).toHaveCount(0);

  if (total <= PAGE_SIZE) {
    // One page: no link to older cases, and no link back.
    await expect(showOlderCases(page)).toHaveCount(0);
    await screenshotEvidence(page, 'older-cases-one-page');
    return;
  }

  const newestFirst = await caseEntries(page).first().textContent();
  await expect(showOlderCases(page)).toBeVisible();
  await screenshotEvidence(page, 'older-cases-first-page');

  await showOlderCases(page).click();
  await expect(page).toHaveURL(/\/cases\?cursor=[0-9a-f-]{36}$/);
  await expect(backToNewest(page)).toBeVisible();
  // The older cases are other cases than the newest page's, and fill what is left of the total.
  await expect(caseEntries(page).first()).not.toHaveText(newestFirst ?? '');
  const olderCount = await caseEntries(page).count();
  expect(olderCount).toBeGreaterThan(0);
  expect(olderCount).toBeLessThanOrEqual(Math.min(total - PAGE_SIZE, PAGE_SIZE));
  await screenshotEvidence(page, 'older-cases-second-page');

  await backToNewest(page).click();
  await expect(page).not.toHaveURL(/cursor=/);
  await expect(backToNewest(page)).toHaveCount(0);
  await expect(showOlderCases(page)).toBeVisible();
  await expect(caseEntries(page)).toHaveCount(PAGE_SIZE);
  await expect(caseEntries(page).first()).toHaveText(newestFirst ?? '');
});
