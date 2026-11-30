import { type Page } from '@playwright/test';
import { allocation, forProject } from '../fixtures/applicants';
import { expect, test } from '../fixtures';
import { applicationForm, FORM_LABELS, NEW_APPLICATION_ADDRESS, submitApplication } from '../helpers/application';
import { CASE_LIST_NAME } from '../helpers/cases';
import { section } from '../helpers/case-page';
import { openCaseTab } from '../helpers/case-tabs';
import { screenshotEvidence } from '../helpers/evidence';
import { mainArea } from '../helpers/main-area';
import { mainNavigation, openShellMenu } from '../helpers/shell';
import { marco, paolo, rina } from '../helpers/users';

// Every seeded applicant a journey uses, from the allocation: none may show on a "not allowed" page.
const APPLICANT_NAMES = [
  ...new Set(Object.values(allocation).flatMap((group) => Object.values(group).map((input) => input.applicant))),
];

/** The page shows no applicant's name. */
async function expectNoApplicantNames(page: Page): Promise<void> {
  for (const name of APPLICANT_NAMES) {
    await expect(page.locator('body')).not.toContainText(name);
  }
}

/** The "not allowed" view: its heading, and the message naming the role. */
async function expectNotAllowed(page: Page, message: string): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'You are not allowed to open this page' })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: message })).toHaveText(message);
}

test('approver has no way to start an application', async ({ as }) => {
  const { page } = await as(rina);

  // The console's root address opens the case list (role-access: no landing page).
  await page.goto('/');
  await expect(page).toHaveURL(/\/cases$/);
  await expect(mainArea(page).getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();

  // Neither the case list nor the shell's navigation offers "New application". Below 768 px the navigation is in the menu.
  await expect(mainArea(page).getByText('New application')).toHaveCount(0);
  await expect(mainArea(page).getByRole('link', { name: 'New application' })).toHaveCount(0);
  await openShellMenu(page);
  await expect(mainNavigation(page).getByRole('link')).toHaveText(['Case list']);
  await expect(page.getByRole('link', { name: 'New application' })).toHaveCount(0);
  await expect(page.getByText('New application')).toHaveCount(0);
});

test('approver opens the new application page by its address and sees "not allowed"', async ({ as }) => {
  const { page } = await as(rina);

  await page.goto(NEW_APPLICATION_ADDRESS);

  await expectNotAllowed(page, 'Your role (Approver) cannot use this. Sign in with an account that has access.');
  await expect(applicationForm(page)).toHaveCount(0);
  await expect(page.getByLabel(FORM_LABELS.applicant)).toHaveCount(0);
  await expectNoApplicantNames(page);
  await screenshotEvidence(page, 'unauthorized-approver-new-application');
});

test('loan operations opens the new application page by its address and sees "not allowed"', async ({ as }) => {
  const { page } = await as(marco);

  await page.goto(NEW_APPLICATION_ADDRESS);

  await expectNotAllowed(page, 'Your role (Loan operations) cannot use this. Sign in with an account that has access.');
  await expect(applicationForm(page)).toHaveCount(0);
  await expect(page.getByLabel(FORM_LABELS.applicant)).toHaveCount(0);
  await expectNoApplicantNames(page);
});

test('approver opens a case outside her view by its address and sees "not allowed"', async ({ as }) => {
  const ramon = forProject(allocation.autoDeclined, test.info());
  const officer = await as(paolo);
  const approver = await as(rina);

  // Paolo creates the case in this test: Ramon Cruz's application is auto-declined, so it is
  // outside the approver's view.
  const { caseUrl, reference } = await submitApplication(officer.page, ramon);
  await openCaseTab(officer.page, 'Overview');
  await expect(section(officer.page, 'Decision outcome').getByRole('heading', { level: 2 })).toHaveText('Auto-declined');

  await approver.page.goto(caseUrl);

  await expectNotAllowed(approver.page, "Your role (Approver) can't open this case at its current stage.");
  await expect(approver.page.locator('body')).not.toContainText(reference);
  await expect(approver.page.locator('body')).not.toContainText(ramon.applicant);
  await screenshotEvidence(approver.page, 'unauthorized-approver-case-outside-view');
});

test('loan operations opens a case outside his view by its address and sees "not allowed"', async ({ as }) => {
  const ramon = forProject(allocation.autoDeclined, test.info());
  const officer = await as(paolo);
  const operator = await as(marco);

  // Paolo creates the case in this test: Ramon Cruz's application is auto-declined, so it is
  // outside loan operations' view. The test runs at desktop and at phone width, one per project.
  const { caseUrl, reference } = await submitApplication(officer.page, ramon);
  await openCaseTab(officer.page, 'Overview');
  await expect(section(officer.page, 'Decision outcome').getByRole('heading', { level: 2 })).toHaveText('Auto-declined');

  await operator.page.goto(caseUrl);

  await expectNotAllowed(operator.page, "Your role (Loan operations) can't open this case at its current stage.");
  await expect(operator.page.locator('body')).not.toContainText(reference);
  await expect(operator.page.locator('body')).not.toContainText(ramon.applicant);
  await screenshotEvidence(operator.page, 'unauthorized-loan-operations-case-outside-view');
});

test('signed-out browser opens a console page and is shown the sign-in page', async ({ page }) => {
  await page.goto('/cases');

  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Staff console' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  // The case list is a table from 768 px up and a list below it: neither may show.
  await expect(page.getByRole('table', { name: CASE_LIST_NAME })).toHaveCount(0);
  await expect(page.getByRole('list', { name: CASE_LIST_NAME })).toHaveCount(0);
});
