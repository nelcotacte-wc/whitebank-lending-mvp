import { allocation, forProject } from '../fixtures/applicants';
import { expect, test } from '../fixtures';
import {
  CASE_PAGE_ADDRESS,
  fillApplicationForm,
  openApplicationForm,
  submitApplication,
  submitButton,
} from '../helpers/application';
import { countApplicantCases, expectCaseCountTwice, newestCaseReference, openCaseList } from '../helpers/cases';
import { readCaseReference, section } from '../helpers/case-page';
import { openCaseTab } from '../helpers/case-tabs';
import { screenshotEvidence } from '../helpers/evidence';
import { paolo } from '../helpers/users';

test('double click on submit creates one application and lands on its page', async ({ as }) => {
  const ramon = forProject(allocation.autoDeclined, test.info());
  const { page } = await as(paolo);
  await openCaseList(page);
  const before = await countApplicantCases(page, ramon.applicant);

  await openApplicationForm(page);
  await fillApplicationForm(page, ramon);
  await submitButton(page).dblclick();

  await expect(page).toHaveURL(CASE_PAGE_ADDRESS);
  const reference = await readCaseReference(page);
  await screenshotEvidence(page, 'duplicates-double-click-case');

  // Read twice, each time after reopening the list, so a second application that lands late
  // still shows. The newest Ramon Cruz row is the one he landed on.
  await expectCaseCountTwice(page, ramon.applicant, before + 1);
  await expect
    .poll(async () => {
      await openCaseList(page);
      return newestCaseReference(page, ramon.applicant);
    })
    .toBe(reference);
});

// Nico Villareal's application stays open (REFERRED), so this runs once per stack and at desktop width only.
test('second application for an applicant with an open one shows the duplicate message and creates nothing @desktop-only', async ({
  as,
}) => {
  const nico = allocation.secondApplication.desktop;
  const { page } = await as(paolo);

  const first = await submitApplication(page, nico);
  // The scenario's given: his application is REFERRED, so it stays open.
  await openCaseTab(page, 'Overview');
  await expect(section(page, 'Decision outcome').getByRole('heading', { level: 2 })).toHaveText('Referred for review');

  await openApplicationForm(page);
  await fillApplicationForm(page, nico);
  await submitButton(page).click();

  const message = `Nico Villareal already has an open Personal loan application (${first.reference}).`;
  const alert = page.getByRole('alert').filter({ hasText: 'already has an open' });
  await expect(alert.getByText(message, { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(CASE_PAGE_ADDRESS);
  await screenshotEvidence(page, 'duplicates-open-application-message');

  await alert.getByRole('link', { name: 'Open the existing application' }).click();
  await expect(page).toHaveURL(first.caseUrl);
  await expect(page.getByRole('heading', { level: 1, name: first.reference, exact: true })).toBeVisible();

  await expect
    .poll(async () => {
      await openCaseList(page);
      return countApplicantCases(page, nico.applicant);
    })
    .toBe(1);
});
