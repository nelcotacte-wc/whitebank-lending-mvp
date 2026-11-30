import { expect, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll } from './layout';

// The case page's four tabs (AIM-33, case-page-layout). Each tab is a link inside the navigation
// "Case sections" (the open one has aria-current="page"), at its own `?tab=` address, and only the open tab's content is on the page. The case header
// and the tab bar show on every tab. A step that reads a heading or region opens the tab that holds it first.

export const CASE_TABS = ['Overview', 'Decision', 'Decision record', 'History'] as const;
export type CaseTab = (typeof CASE_TABS)[number];

/** The `?tab=` value each tab opens at. */
export const CASE_TAB_PARAMETER: Record<CaseTab, string> = {
  Overview: 'overview',
  Decision: 'decision',
  'Decision record': 'record',
  History: 'history',
};

/** The tab bar, found inside `main`. */
export function caseTabBar(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Case sections', exact: true });
}

/** One tab of the bar, by its full name. */
export function caseTab(page: Page, name: CaseTab): Locator {
  return caseTabBar(page).getByRole('link', { name, exact: true });
}

/**
 * Opens the named tab by its link and waits until it is the selected one. A tab that is already selected is
 * left as it is, so a step that follows another on the same tab does not reload the page.
 */
export async function openCaseTab(page: Page, name: CaseTab): Promise<void> {
  const tab = caseTab(page, name);
  await expect(tab).toBeVisible();
  if ((await tab.getAttribute('aria-current')) !== 'page') {
    await tab.click();
  }
  await expect(tab).toHaveAttribute('aria-current', 'page');
}

/** Asserts exactly one tab is selected: the named one. */
export async function expectOnlyTabSelected(page: Page, name: CaseTab): Promise<void> {
  for (const tab of CASE_TABS) {
    if (tab === name) {
      await expect(caseTab(page, tab)).toHaveAttribute('aria-current', 'page');
    } else {
      await expect(caseTab(page, tab)).not.toHaveAttribute('aria-current', 'page');
    }
  }
}

/** Asserts the address carries the tab's `?tab=` value. */
export async function expectTabAddress(page: Page, name: CaseTab): Promise<void> {
  await expect(page).toHaveURL((url) => url.searchParams.get('tab') === CASE_TAB_PARAMETER[name]);
}

/**
 * Asserts all four tabs are there to follow (each can be scrolled to inside the bar if the bar scrolls on its own)
 * and the page itself does not scroll sideways.
 */
export async function expectTabBarReachable(page: Page): Promise<void> {
  await expect(caseTabBar(page)).toBeVisible();
  await expect(caseTabBar(page).getByRole('link')).toHaveCount(CASE_TABS.length);
  for (const name of CASE_TABS) {
    const tab = caseTab(page, name);
    await tab.scrollIntoViewIfNeeded();
    await expect(tab).toBeVisible();
  }
  await expectNoHorizontalScroll(page);
}
