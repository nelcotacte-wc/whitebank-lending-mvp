import { allocation, forProject } from '../fixtures/applicants';
import { expect, test } from '../fixtures';
import { submitApplication } from '../helpers/application';
import { readCaseReference, section } from '../helpers/case-page';
import {
  CASE_TABS,
  type CaseTab,
  caseTabBar,
  expectOnlyTabSelected,
  expectTabAddress,
  expectTabBarReachable,
  openCaseTab,
} from '../helpers/case-tabs';
import { screenshotEvidence } from '../helpers/evidence';
import { expectNoHorizontalScroll } from '../helpers/layout';
import { paolo } from '../helpers/users';

// "The case page tabs work in the browser" (browser-journeys, AIM-33). Every test runs at desktop and at phone
// width, one per project, and creates its own case, so none depends on another.
//
// The case is Ramon Cruz's: his applications are auto-declined, which is not open, so the journey takes no
// applicant from the F1/F2 timeline (README, "Journey order and applicants") and any width may repeat it.
// The checks read what every case has on each tab: its named section, and on the History tab the creation entry.

/** The section each tab shows, by its heading, and the section of another tab that must not be on the page. */
const SECTION_OF: Record<CaseTab, string> = {
  Overview: 'Decision outcome',
  Decision: 'Decision summary',
  'Decision record': 'Decision record',
  History: 'History',
};

const CREATION_REASON = 'Application captured by the loan officer.';

test('each tab opens at its address, shows its content and keeps the reference and the tab bar', async ({ as }) => {
  const { page } = await as(paolo);
  const { caseUrl, reference } = await submitApplication(page, forProject(allocation.autoDeclined, test.info()));

  // A case opens on its Overview.
  await expectOnlyTabSelected(page, 'Overview');
  await expect(section(page, SECTION_OF.Overview)).toBeVisible();

  for (const tab of ['Decision', 'Decision record', 'History'] as const) {
    await openCaseTab(page, tab);
    await expectTabAddress(page, tab);
    await expectOnlyTabSelected(page, tab);
    await expect(section(page, SECTION_OF[tab])).toBeVisible();
    // Only the open tab's content is on the page.
    await expect(section(page, SECTION_OF.Overview)).toHaveCount(0);
    // The case reference and the tab bar stay.
    expect(await readCaseReference(page)).toBe(reference);
    await expect(caseTabBar(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`^${caseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?`));
    await screenshotEvidence(page, `case-tabs-${tab.toLowerCase().replace(/ /g, '-')}`);
  }
  await expect(section(page, 'History').getByText(CREATION_REASON, { exact: true })).toBeVisible();
});

test('a tab opens by its address', async ({ as }) => {
  const { page } = await as(paolo);
  const { caseUrl, reference } = await submitApplication(page, forProject(allocation.autoDeclined, test.info()));

  await page.goto(`${caseUrl}?tab=history`);

  await expectOnlyTabSelected(page, 'History');
  expect(await readCaseReference(page)).toBe(reference);
  await expect(section(page, 'History').getByText(CREATION_REASON, { exact: true })).toBeVisible();
  await expect(section(page, SECTION_OF.Overview)).toHaveCount(0);
});

test('every tab is reachable and the page does not scroll sideways at the browser width', async ({ as }) => {
  const { page } = await as(paolo);
  const { caseUrl } = await submitApplication(page, forProject(allocation.autoDeclined, test.info()));
  await page.goto(caseUrl);

  await expectTabBarReachable(page);
  for (const tab of CASE_TABS) {
    await openCaseTab(page, tab);
    await expectOnlyTabSelected(page, tab);
    await expect(section(page, SECTION_OF[tab])).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
  await screenshotEvidence(page, 'case-tabs-reachable');
});
