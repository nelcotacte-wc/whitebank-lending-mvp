import { expect, type Locator, type Page } from '@playwright/test';
import { type ApplicantInput } from '../fixtures/applicants';
import { readCaseReference } from './case-page';

// Shared steps for the journeys that capture an application in the staff console. The
// labels are the literal wording of the form, not imported from the app (design D1).

export const CONSENTS = ['Credit bureau check', 'Data processing (Data Privacy Act)', 'Terms and conditions'] as const;

export const FORM_LABELS = {
  form: 'New application',
  applicant: 'Applicant',
  amount: 'Loan amount (PHP)',
  tenorMonths: 'Tenor (months)',
  declaredIncome: 'Declared monthly income (PHP)',
  verifiedIncome: 'Verified monthly income (PHP)',
  submit: 'Submit application',
} as const;

export const NEW_APPLICATION_ADDRESS = '/applications/new';

/** How long the form may take to hydrate, and to show the values just filled. */
const FORM_READY_TIMEOUT_MS = 15_000;

/** The loan officer's new application form. */
export function applicationForm(page: Page): Locator {
  return page.getByRole('form', { name: FORM_LABELS.form });
}

/**
 * Waits until React has reached the form, so what a person types is not lost when it does.
 *
 * The sign: React stores a `__reactProps$<id>` property on a DOM node when it hydrates the node,
 * during render, and the commit follows straight after. The form is a client component, so the
 * property on the form element means React has taken it over; before that, only the server's
 * HTML is on screen and typing can be wiped. Nothing user-visible changes at hydration (the
 * submit button is enabled in the server HTML), so this is the best observable sign.
 * MISSING HOOK: `packages/ui/src/components/application-form.tsx` (frontend-dev lane) could keep
 * "Submit application" disabled, or set a `data-ready` attribute, until hydrated. Until then this
 * stays, and the fill is never retried.
 */
async function waitForFormHydrated(page: Page): Promise<void> {
  await expect
    .poll(() => applicationForm(page).evaluate((form) => Object.keys(form).some((key) => key.startsWith('__reactProps$'))), {
      timeout: FORM_READY_TIMEOUT_MS,
      message: `The "${FORM_LABELS.form}" form never hydrated: React did not take over the form in ${String(FORM_READY_TIMEOUT_MS)} ms, so typing could be lost.`,
    })
    .toBe(true);
}

/** Opens the new application form (as a loan officer) and waits until it is interactive. */
export async function openApplicationForm(page: Page): Promise<void> {
  await page.goto(NEW_APPLICATION_ADDRESS);
  await expect(page.getByRole('heading', { level: 1, name: FORM_LABELS.form })).toBeVisible();
  await expect(applicationForm(page)).toBeVisible();
  await waitForFormHydrated(page);
}

/**
 * Chooses the applicant by name, from the styled list (loan-applications "The applicant is chosen from a styled
 * list"): click the field, then the option. Returns the applicant's name as the field shows it, so the choice can be checked later.
 */
async function selectApplicant(page: Page, name: string): Promise<string> {
  await page.getByRole('combobox', { name: FORM_LABELS.applicant }).click();
  const option = page.getByRole('option', { name });
  await expect(option).toHaveCount(1);
  const shown = (await option.textContent())?.trim();
  if (!shown) {
    throw new Error(`The form has no applicant named ${name}.`);
  }
  await option.click();
  return shown;
}

/** Types the amount, the tenor and both incomes, once each. */
async function fillAmounts(page: Page, input: ApplicantInput, amount: string): Promise<void> {
  await page.getByLabel(FORM_LABELS.amount).fill(amount);
  await page.getByLabel(FORM_LABELS.tenorMonths).fill(String(input.tenorMonths));
  await page.getByLabel(FORM_LABELS.declaredIncome).fill(input.declaredIncome);
  await page.getByLabel(FORM_LABELS.verifiedIncome).fill(input.verifiedIncome);
}

/**
 * Ticks the three consents, once each. The label's overlay covers the whole row, so the
 * checkbox itself never receives a click. A person clicks the label, and so does this.
 */
async function giveConsents(page: Page): Promise<void> {
  for (const consent of CONSENTS) {
    await page.getByText(consent, { exact: true }).click();
  }
}

/** Asserts, once, that the form holds every value that was entered. */
async function expectFormHolds(page: Page, input: ApplicantInput, amount: string, applicantShown: string): Promise<void> {
  const within = { timeout: FORM_READY_TIMEOUT_MS };
  await expect(page.getByRole('combobox', { name: FORM_LABELS.applicant })).toHaveText(applicantShown, within);
  await expect(page.getByLabel(FORM_LABELS.amount)).toHaveValue(amount, within);
  await expect(page.getByLabel(FORM_LABELS.tenorMonths)).toHaveValue(String(input.tenorMonths), within);
  await expect(page.getByLabel(FORM_LABELS.declaredIncome)).toHaveValue(input.declaredIncome, within);
  await expect(page.getByLabel(FORM_LABELS.verifiedIncome)).toHaveValue(input.verifiedIncome, within);
  for (const consent of CONSENTS) {
    await expect(page.getByRole('checkbox', { name: consent })).toBeChecked(within);
  }
}

/**
 * Fills the open form once: the applicant, the amounts, the tenor, both incomes and the three
 * consents, then asserts the values once. Never retried: if the console drops what was typed,
 * the journey fails and it is a product defect (design D7). `amount` overrides the input's
 * amount, for a value outside the product limits. Call `openApplicationForm` first.
 */
export async function fillApplicationForm(
  page: Page,
  input: ApplicantInput,
  overrides: { readonly amount?: string } = {},
): Promise<void> {
  const amount = overrides.amount ?? input.amount;
  const applicantShown = await selectApplicant(page, input.applicant);
  await fillAmounts(page, input, amount);
  await giveConsents(page);
  await expectFormHolds(page, input, amount, applicantShown);
}

export function submitButton(page: Page): Locator {
  return page.getByRole('button', { name: FORM_LABELS.submit });
}

/** The case page address, e.g. /cases/<id>. */
export const CASE_PAGE_ADDRESS = /\/cases\/[^/?#]+$/;

/**
 * Opens the form, fills it, submits it and waits for the new case page. Returns the case page's
 * address and the case reference. The submit decides synchronously, with up to 10 s of service
 * deadlines, so the expect timeout covers it.
 */
export async function submitApplication(
  page: Page,
  input: ApplicantInput,
): Promise<{ readonly caseUrl: string; readonly reference: string }> {
  await openApplicationForm(page);
  await fillApplicationForm(page, input);
  await submitButton(page).click();
  await expect(page).toHaveURL(CASE_PAGE_ADDRESS);
  const reference = await readCaseReference(page);
  return { caseUrl: page.url(), reference };
}

/**
 * The value an earlier step of a serial group left for this one, or an error naming the step that did not run.
 * One definition for every journey file (a step that failed skips the later ones, so this is a second guard).
 */
export function requireEarlierStep<T>(value: T | undefined, whatIsMissing: string, earlierStep: string): T {
  if (value === undefined) {
    throw new Error(`The ${earlierStep} did not run, so there is no ${whatIsMissing}.`);
  }
  return value;
}

/** The case address an earlier step left. `earlierStep` names that step, for example "referred submission". */
export function requireCaseUrl(caseUrl: string | undefined, earlierStep: string): string {
  return requireEarlierStep(caseUrl, 'case to open', earlierStep);
}
