import { allocation, forProject } from '../fixtures/applicants';
import { expect, test } from '../fixtures';
import {
  applicationForm,
  CASE_PAGE_ADDRESS,
  CONSENTS,
  FORM_LABELS,
  fillApplicationForm,
  openApplicationForm,
  submitApplication,
  submitButton,
} from '../helpers/application';
import { countApplicantCases, expectCaseCountTwice, openCaseList } from '../helpers/cases';
import { caseHeader, escapeRegExp, fact, section } from '../helpers/case-page';
import { openCaseTab } from '../helpers/case-tabs';
import { screenshotEvidence } from '../helpers/evidence';
import { expectEachOnScreen, expectNoHorizontalScroll } from '../helpers/layout';
import { paolo } from '../helpers/users';
import { PHONE_WIDTH } from '../viewports';

// Ramon Cruz's applications are auto-declined, which is not open, so these journeys repeat freely.

test('submit lands on the new case page', async ({ as }) => {
  const ramon = forProject(allocation.autoDeclined, test.info());
  const { page } = await as(paolo);

  const { reference } = await submitApplication(page, ramon);

  await expect(page).toHaveURL(CASE_PAGE_ADDRESS);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^APP-/);
  expect(reference).toMatch(/^APP-/);
  await expect(fact(caseHeader(page), 'Applicant')).toHaveText('Ramon Cruz');
  await openCaseTab(page, 'Overview');
  await expect(section(page, 'Request and income').getByText('₱100,000.00 over 12 months', { exact: true })).toBeVisible();
  await screenshotEvidence(page, 'capture-submit-lands-on-case');
});

test('amount outside the product limits is refused at the field and creates nothing', async ({ as }) => {
  const ramon = forProject(allocation.autoDeclined, test.info());
  const { page } = await as(paolo);
  await openCaseList(page);
  const before = await countApplicantCases(page, ramon.applicant);

  await openApplicationForm(page);
  await fillApplicationForm(page, ramon, { amount: '600000' });
  await submitButton(page).click();

  const message = 'Amount must be between ₱20,000.00 and ₱500,000.00.';
  const amountHint = '₱20,000.00 to ₱500,000.00';
  const amount = page.getByLabel(FORM_LABELS.amount);
  await expect(applicationForm(page).getByText(message, { exact: true })).toBeVisible();
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  // The field is described by its range hint first and then by the error, so the description is
  // both, in that order. Anchored at both ends: nothing else may be in it.
  await expect(amount).toHaveAccessibleDescription(new RegExp(`^${escapeRegExp(amountHint)} ${escapeRegExp(message)}$`));
  await expect(page).not.toHaveURL(CASE_PAGE_ADDRESS);

  // What he entered is still in the form.
  await expect(amount).toHaveValue('600000');
  await expect(page.getByRole('combobox', { name: FORM_LABELS.applicant })).toHaveText('Ramon Cruz (SYN-0003)');
  await expect(page.getByLabel(FORM_LABELS.tenorMonths)).toHaveValue(String(ramon.tenorMonths));
  await expect(page.getByLabel(FORM_LABELS.declaredIncome)).toHaveValue(ramon.declaredIncome);
  await expect(page.getByLabel(FORM_LABELS.verifiedIncome)).toHaveValue(ramon.verifiedIncome);
  for (const consent of CONSENTS) {
    await expect(page.getByRole('checkbox', { name: consent })).toBeChecked();
  }
  await screenshotEvidence(page, 'capture-amount-out-of-limits');

  // Read twice, each time after reopening the list, so an application that lands late still shows.
  await expectCaseCountTwice(page, ramon.applicant, before);
});

test('form fits at phone width: every field, the consents and submit can be used @phone-only', async ({ as }) => {
  const ramon = forProject(allocation.autoDeclined, test.info());
  const { page } = await as(paolo);

  await openApplicationForm(page);
  expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
  await expectNoHorizontalScroll(page);

  await fillApplicationForm(page, ramon);

  // Each control is on screen horizontally, and the page still does not scroll sideways.
  const controls = [
    page.getByLabel(FORM_LABELS.applicant),
    page.getByLabel(FORM_LABELS.amount),
    page.getByLabel(FORM_LABELS.tenorMonths),
    page.getByLabel(FORM_LABELS.declaredIncome),
    page.getByLabel(FORM_LABELS.verifiedIncome),
    ...CONSENTS.map((consent) => page.getByRole('checkbox', { name: consent })),
    submitButton(page),
  ];
  await expectEachOnScreen(controls);
  await expect(submitButton(page)).toBeEnabled();
  await expectNoHorizontalScroll(page);
  await screenshotEvidence(page, 'capture-form');
});
