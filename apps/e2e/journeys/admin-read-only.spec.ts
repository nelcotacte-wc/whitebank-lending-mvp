import { type Locator, type Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { expectNoHorizontalScroll } from '../helpers/layout';
import { mainArea } from '../helpers/main-area';
import { mainNavigation, openShellMenu, shellPanel } from '../helpers/shell';
import { leo } from '../helpers/users';

// AIM-35, admin-read-only-views and the console-shell delta: Leo Santiago's two read-only pages. Each test opens the
// page from the admin navigation with his saved session (no sign-in, so no sign-in budget is used). Both widths run
// (the desktop project at 1280 px, the phone project at 360 px). The pages are only read: nothing is changed.

const ADMIN_LINKS = ['Simulated services', 'Users and roles', 'Credit policy'] as const;
const NOT_IN_RELEASE = [
  'Customer site',
  'Real credit bureau and KYC/AML',
  'Real core banking and payouts',
  'Editing users',
  'Editing credit policy',
] as const;
const REPLAY_LINE = 'Every decision records the product, rule set and scorecard versions it used, so it can be replayed.';

/** Words that must never appear on either page (no password, hash, session, token or tenant id). */
const SECRET_WORDS = /password|hash|session|token|tenant id|\$2[aby]\$/i;

/** Text of the main area that is on screen. A table and the phone cards may both be in the page, one hidden. */
function visibleText(page: Page, text: string | RegExp, exact = false): Locator {
  return mainArea(page).getByText(text, { exact }).filter({ visible: true });
}

/** Opens a page by its link in the admin navigation (in the menu at phone width) and waits for its heading. */
async function openFromNavigation(page: Page, linkName: (typeof ADMIN_LINKS)[number]): Promise<void> {
  await page.goto('/');
  await openShellMenu(page);
  await mainNavigation(page).getByRole('link', { name: linkName, exact: true }).click();
  await expect(mainArea(page).getByRole('heading', { level: 1, name: linkName, exact: true })).toBeVisible();
}

/** The shell header, "Read only", and no secret or edit control: the "Header and label" and "Nothing to edit" scenarios. */
async function expectReadOnlyPage(page: Page, heading: string): Promise<void> {
  const main = mainArea(page);
  await expect(main.getByText('Tenant administrator · Leo Santiago', { exact: true })).toBeVisible();
  await expect(main.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible();
  await expect(visibleText(page, 'Read only', true)).toHaveCount(1);
  await expect(main).not.toContainText(SECRET_WORDS);
  await expect(main.locator('form, input, textarea, select')).toHaveCount(0);
  await expect(main.getByRole('button')).toHaveCount(0);
  await expect(main.getByText(/Editing users|Editing credit policy/)).toHaveCount(0);
  await expectNoHorizontalScroll(page);
}

test('the administrator navigation lists the three pages and marks the current one', async ({ as }) => {
  const { page } = await as(leo);
  await page.goto('/');
  await expect(mainArea(page).getByRole('heading', { level: 1, name: 'Simulated services', exact: true })).toBeVisible();
  await openShellMenu(page);

  await expect(mainNavigation(page).getByRole('link')).toHaveText([...ADMIN_LINKS]);
  await expect(mainNavigation(page).getByRole('link', { name: 'Simulated services', exact: true })).toHaveAttribute('aria-current', 'page');

  for (const name of ['Users and roles', 'Credit policy'] as const) {
    await openFromNavigation(page, name);
    await openShellMenu(page);
    await expect(mainNavigation(page).getByRole('link')).toHaveText([...ADMIN_LINKS]);
    await expect(mainNavigation(page).getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
  }
});

test('the admin shell lists its not-built items as text, not links', async ({ as }) => {
  const { page } = await as(leo);
  await page.goto('/');
  await expect(mainArea(page).getByRole('heading', { level: 1, name: 'Simulated services', exact: true })).toBeVisible();
  await openShellMenu(page);

  const panel = shellPanel(page);
  await expect(panel.getByText('Not in this release', { exact: true })).toBeVisible();
  for (const item of NOT_IN_RELEASE) {
    await expect(panel.getByText(item, { exact: true })).toBeVisible();
    await expect(panel.getByRole('link', { name: item, exact: true })).toHaveCount(0);
  }
  // No internal ticket key anywhere in the shell.
  await expect(panel).not.toContainText(/AIM-\d+/);
  await expectNoHorizontalScroll(page);
});

test('Leo opens Users and roles and sees six users, read only, with no secrets', async ({ as }) => {
  const { page } = await as(leo);
  await openFromNavigation(page, 'Users and roles');

  await expectReadOnlyPage(page, 'Users and roles');
  // Six users: one visible email each.
  await expect(visibleText(page, /@whitebank\.test/)).toHaveCount(6);
  for (const name of ['Paolo Tan', 'Rina Aquino', 'Ben Castro', 'Marco Bautista', 'Ella Reyes', 'Leo Santiago']) {
    await expect(visibleText(page, name, true)).toHaveCount(1);
  }
  await expect(visibleText(page, 'paolo.tan@whitebank.test', true)).toHaveCount(1);
  await expect(visibleText(page, 'Loan officer', true)).toHaveCount(1);
  await expect(visibleText(page, 'Tenant administrator', true)).toHaveCount(1); // Leo's role cell (the context line also reads "· Leo Santiago", so it is not an exact match)
  // Users are grouped by console: each console is a group heading once, with its count beside it.
  await expect(page.getByRole('heading', { level: 2, name: /^Staff console\s*5$/ })).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 2, name: /^Admin console\s*1$/ })).toHaveCount(1);
  await expect(visibleText(page, 'Console', true)).toHaveCount(0); // no Console column
  await expect(visibleText(page, 'Active', true)).toHaveCount(6);
  await expect(visibleText(page, 'Inactive', true)).toHaveCount(0);
});

test('approvers show their authority and other users show none', async ({ as }) => {
  const { page } = await as(leo);
  await openFromNavigation(page, 'Users and roles');
  await expect(visibleText(page, /@whitebank\.test/)).toHaveCount(6);

  // Exactly two authorities, with the limit to the centavo and the grades.
  await expect(visibleText(page, /Up to ₱/)).toHaveCount(2);
  await expect(visibleText(page, /Up to ₱1,000,000\.00/)).toHaveCount(1);
  await expect(visibleText(page, /Up to ₱250,000\.00/)).toHaveCount(1);
  await expect(visibleText(page, /grades A, B, C/)).toHaveCount(2);
  await expectNoHorizontalScroll(page);
});

test('Leo opens Credit policy and sees the product, rule set and scorecard in force, read only', async ({ as }) => {
  const { page } = await as(leo);
  await openFromNavigation(page, 'Credit policy');

  await expectReadOnlyPage(page, 'Credit policy');
  const main = mainArea(page);

  // The three versions, each named with its version, and the replay line.
  await expect(main).toContainText(/product.{0,80}version v?1(?!\d)/is);
  await expect(main).toContainText(/rule set.{0,80}version v?1(?!\d)/is);
  await expect(main).toContainText(/scorecard.{0,80}version v?1(?!\d)/is);
  await expect(main.getByText(REPLAY_LINE, { exact: true })).toBeVisible();

  // The jump links lead to the three panels, in reading order: product, rules, score.
  const jumpLinks = main.getByRole('navigation', { name: 'Policy sections' }).getByRole('link');
  await expect(jumpLinks).toHaveText(['Personal loan v1', 'Rule set v1', 'Scorecard v1']);
  await jumpLinks.nth(2).click();
  await expect(main.getByRole('heading', { level: 2, name: 'Scorecard v1' })).toBeInViewport();

  // The product: limits to the centavo, the tenor range, the fee and the monthly rate for each grade.
  await expect(main).toContainText('₱20,000.00');
  await expect(main).toContainText('₱500,000.00');
  await expect(main).toContainText('₱300,000.00');
  await expect(main).toContainText(/6 to 36 months/);
  await expect(main).toContainText('2%');
  await expect(main).toContainText('1.2%');
  for (const grade of ['A', 'B', 'C', 'D', 'E']) {
    await expect(main.getByRole('list', { name: 'Monthly rate by grade' }).getByRole('img', { name: `Grade ${grade}` })).toBeVisible();
    await expect(main.getByRole('list', { name: 'Lowest score for each grade' }).getByRole('img', { name: `Grade ${grade}` })).toBeVisible();
  }

  // The rule set: knockouts and decision bands (approve from 700, refer from 600).
  await expect(main).toContainText(/knockouts?/i);
  await expect(main).toContainText(/triggers?/i);
  await expect(main).toContainText('700');
  await expect(main).toContainText('600');
  await expect(main.getByText('Below score 600', { exact: true })).toBeVisible();
  await expect(main.getByText('From score 700', { exact: true })).toBeVisible();
  await expect(main.getByText('Knockouts and referral triggers apply first, whatever the score.', { exact: true })).toBeVisible();

  // The scorecard: base points and the lowest score for each grade.
  await expect(main).toContainText('552');
  for (const minimum of ['740', '700', '600', '560']) {
    await expect(main).toContainText(minimum);
  }
  await expectNoHorizontalScroll(page);
});
