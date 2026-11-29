import { expect, type Locator, type Page } from '@playwright/test';
import { type CounterOfferInput } from '../fixtures/applicants';
import { caseHeader, escapeRegExp } from './case-page';
import { confirmButton, mainArea, mainButton, openDialog, panel, waitUntilHydrated } from './main-area';

// The review of a referred case: the loan officer's recommendation form, the approver's panel with its
// confirmation, the conflict message a stale page gets, and the header's decision line. Each helper takes
// the expected values from the journey, which takes them from the spec: this file holds no figure. Controls
// are found inside `main` by role and accessible name. Decline and return are not walked here; the unhappy
// paths use `expectApproverActions` to read which of the three actions are available.

const RECOMMENDATION_FORM = 'Recommendation';
const DECISION_FORM = 'Decision';
const APPROVER_PANEL = 'Your decision';
const REASON_FIELD = 'Reason (required)';
const NOTE_FIELD = 'Note (required)';
const AMOUNT_FIELD = 'Counter-offer amount (PHP)';
const TENOR_FIELD = 'Counter-offer tenor (months)';
/** The refusal an approval gets from a page another approver's decision made stale (credit-approval). */
const CONFLICT_MESSAGE = 'This case was changed by someone else. Reload the case to see its current state.';

/** The recommendation form of a REFERRED case. */
export function recommendationForm(page: Page): Locator {
  return mainArea(page).getByRole('form', { name: RECOMMENDATION_FORM, exact: true });
}

/** The approver's panel of a RECOMMENDED case. */
export function approverPanel(page: Page): Locator {
  return panel(page, APPROVER_PANEL);
}

/** Asserts the page offers the recommendation form, with its "Send recommendation" action and no confirmation open. */
export async function expectRecommendationForm(page: Page): Promise<void> {
  await expect(recommendationForm(page)).toBeVisible();
  await expect(mainButton(page, 'Send recommendation')).toBeVisible();
  await expect(openDialog(page)).toHaveCount(0);
}

/**
 * Waits until the recommendation form takes input, then chooses one of its three options by label ("Approve",
 * "Decline", "Counter-offer") and asserts it is checked. Returns the form.
 */
export async function chooseRecommendation(page: Page, label: 'Approve' | 'Decline' | 'Counter-offer'): Promise<Locator> {
  await waitUntilHydrated(page, RECOMMENDATION_FORM);
  const form = recommendationForm(page);
  const choice = form.getByRole('radio', { name: label, exact: true });
  await choice.check();
  await expect(choice).toBeChecked();
  return form;
}

/**
 * Picks the reason in the form's list by the words the journey gives ("Affordability"): the form lists each
 * reason as that word, a colon and its explanation. Asserts exactly one reason starts that way and is selected.
 */
export async function pickReason(form: Locator, words: string): Promise<void> {
  const reason = reasonField(form);
  const listed = reason.getByRole('option', { name: new RegExp(`^${escapeRegExp(words)}:`) });
  await expect(listed, `the reasons list one reason starting "${words}:"`).toHaveCount(1);
  const code = await listed.getAttribute('value');
  if (code === null || code === '') {
    throw new Error(`The reason "${words}" has no value to select.`);
  }
  await reason.selectOption(code);
  await expect(listed).toHaveJSProperty('selected', true);
}

/**
 * Waits until the form takes input, chooses "Counter-offer", types the amount and tenor, picks the reason and
 * types the note. Every typed value is asserted to be kept. The reason is picked by the words the journey gives
 * ("Affordability"): the form lists each reason as that word, a colon and its explanation.
 */
export async function fillCounterOffer(page: Page, input: CounterOfferInput): Promise<void> {
  const form = await chooseRecommendation(page, 'Counter-offer');

  const amount = form.getByRole('textbox', { name: AMOUNT_FIELD, exact: true });
  await amount.fill(input.amount);
  await expect(amount).toHaveValue(input.amount);
  const tenor = form.getByRole('textbox', { name: TENOR_FIELD, exact: true });
  await tenor.fill(String(input.tenorMonths));
  await expect(tenor).toHaveValue(String(input.tenorMonths));

  await pickReason(form, input.reason);
  await fillNote(form, input.note);
}

/** Types the required note and asserts it was kept. */
export async function fillNote(form: Locator, text: string): Promise<void> {
  const note = form.getByRole('textbox', { name: NOTE_FIELD, exact: true });
  await note.fill(text);
  await expect(note).toHaveValue(text);
}

/** The recommendation form's "Reason (required)" list. */
export function reasonField(form: Locator): Locator {
  return form.getByRole('combobox', { name: REASON_FIELD, exact: true });
}

/** The recommendation form's "Note (required)" field. */
export function noteField(form: Locator): Locator {
  return form.getByRole('textbox', { name: NOTE_FIELD, exact: true });
}

/** Presses "Send recommendation". The confirmation opens; nothing is sent until it is confirmed. */
export async function pressSendRecommendation(page: Page): Promise<void> {
  await mainButton(page, 'Send recommendation').click();
}

/**
 * Asserts the recommendation's confirmation is open. The spec gives it no sentence ("and confirms"), so only
 * that it is open is asserted here; the header's decision line and the notice after it carry the figures.
 */
export async function expectRecommendationConfirmation(page: Page): Promise<Locator> {
  const dialog = openDialog(page);
  await expect(dialog).toBeVisible();
  await expect(confirmButton(dialog)).toBeVisible();
  return dialog;
}

/** Asserts the case header shows the decision a person made, in the spec's words ("Recommended by …", "Approved by …"). */
export async function expectDecisionLine(page: Page, line: string): Promise<void> {
  const shown = caseHeader(page).getByText(line, { exact: true });
  await expect(shown).toHaveCount(1);
  await expect(shown).toBeVisible();
}

/** What the approver's panel shows for a recommended case, from the spec. */
export interface ExpectedApproverView {
  /** For example "Your authority: up to ₱1,000,000.00 for grades A, B, C". */
  readonly authority: string;
  /** "This case is within your authority", or null for a case outside it. */
  readonly withinAuthority: string | null;
  /** For example "Differs from the automated recommendation (₱160,000.00 over 24 months)". */
  readonly differs: string;
  /** The reason as the panel words it, for example "Affordability: a lower instalment fits the applicant's income.". */
  readonly reason: string;
  /** The loan officer's note, as typed. */
  readonly note: string;
}

/**
 * Asserts the approver's panel of a RECOMMENDED case: the approver's authority line, the within-authority line,
 * and the counter-offer's difference line with the reason and the note. The panel shows the note as "Note: " and
 * the note, so that is the line matched.
 */
export async function expectApproverPanel(page: Page, expected: ExpectedApproverView): Promise<void> {
  const decision = approverPanel(page);
  await expect(decision).toBeVisible();
  await expect(decision.getByText(expected.authority, { exact: true })).toBeVisible();
  if (expected.withinAuthority !== null) {
    await expect(decision.getByText(expected.withinAuthority, { exact: true })).toBeVisible();
  }
  await expect(decision.getByText(expected.differs, { exact: true })).toBeVisible();
  // The same sentence is also an option of the decline form's reason list, so match the paragraph only.
  await expect(decision.getByRole('paragraph').getByText(expected.reason, { exact: true })).toBeVisible();
  await expect(decision.getByText(`Note: ${expected.note}`, { exact: true })).toBeVisible();
}

/** Asserts which of the approver's three actions are available. Each is a button inside `main`. */
export async function expectApproverActions(
  page: Page,
  expected: { readonly approve: boolean; readonly decline: boolean; readonly returnToOfficer: boolean },
): Promise<void> {
  const actions = [
    ['Approve', expected.approve],
    ['Decline', expected.decline],
    ['Return to loan officer', expected.returnToOfficer],
  ] as const;
  for (const [name, available] of actions) {
    const button = mainButton(page, name);
    await expect(button).toBeVisible();
    if (available) {
      await expect(button).toBeEnabled();
    } else {
      await expect(button).toBeDisabled();
    }
  }
}

/** Waits until the decision form takes clicks, then presses "Approve". The confirmation opens. */
export async function pressApprove(page: Page): Promise<void> {
  await waitUntilHydrated(page, DECISION_FORM);
  await mainButton(page, 'Approve').click();
}

/**
 * Asserts the approval's confirmation shows the spec's sentence in full, for example "Approve ₱120,000.00 over
 * 36 months, grade C, 1.6% a month?". The confirmation carries it as its title. Returns the dialog.
 */
export async function expectApprovalConfirmation(page: Page, sentence: string): Promise<Locator> {
  const dialog = openDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: sentence, exact: true })).toBeVisible();
  return dialog;
}

/**
 * Asserts the page shows the conflict message with its "Reload" control, in the one refusal alert. Returns the
 * alert. The refusal adds no status notice: the journey asserts that with `expectNoStatusNoticeAtAll`.
 */
export async function expectConflictMessage(page: Page): Promise<Locator> {
  const refusal = mainArea(page).getByRole('alert').filter({ hasText: CONFLICT_MESSAGE });
  await expect(refusal).toHaveCount(1);
  await expect(refusal.getByText(CONFLICT_MESSAGE, { exact: true })).toBeVisible();
  await expect(refusal.getByRole('link', { name: 'Reload', exact: true })).toBeVisible();
  return refusal;
}

/** Chooses "Reload" in the conflict message. */
export async function pressReload(page: Page): Promise<void> {
  const refusal = mainArea(page).getByRole('alert').filter({ hasText: CONFLICT_MESSAGE });
  await refusal.getByRole('link', { name: 'Reload', exact: true }).click();
}
