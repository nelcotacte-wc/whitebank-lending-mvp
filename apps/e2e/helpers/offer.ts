import { expect, type Locator, type Page } from '@playwright/test';
import { afterHeading, fact, factLabels } from './case-page';
import { confirmButton, mainArea, mainButton, openDialog, panel, waitUntilHydrated } from './main-area';

// The offer panel of the case page: prepare the offer, read its figures, record the borrower's acceptance
// behind its confirmation. Each helper takes the expected values from the journey, which takes them from
// the spec: this file holds no figure. Controls are found inside `main` by role and name.

const OFFER_PANEL = 'Offer';
const QUOTE_REFERENCE = /^SIM-QT-[0-9A-Fa-f]+$/;
const SIGNATURE_REFERENCE = /^SIM-ES-[0-9A-Fa-f]{12}$/;
/** The core's note and the e-signature's label, as the specs word them. */
const QUOTED_BY_CORE = 'Quoted by core banking';
const SIMULATED_E_SIGNATURE = 'Simulated e-signature';
const STATEMENT_REQUIRED = 'Confirm that the borrower accepted the offer.';

/** The offer panel. */
export function offerPanel(page: Page): Locator {
  return panel(page, OFFER_PANEL);
}

/**
 * A "Simulated" badge with the note beside it, inside `scope`: the paragraph that holds both the badge and
 * the text. The badge and the text are separate elements with no role, so this is the one place that pairs them.
 */
export function simulatedNote(scope: Locator, text: string): Locator {
  const page = scope.page();
  return scope
    .locator('p')
    .filter({ has: page.getByText(text, { exact: true }) })
    .filter({ has: page.getByText('Simulated', { exact: true }) });
}

/** The figures an offer shows, as the page words them. The journey takes them from the spec. */
export interface ExpectedOffer {
  /** For example "₱150,000.00". */
  readonly amount: string;
  /** For example "24 months". */
  readonly tenor: string;
  /** For example "24 × ₱8,050.00", or "35 × ₱5,253.33, then ₱5,253.45". */
  readonly instalments: string;
  readonly totalOfPayments: string;
  readonly processingFee: string;
  /** The spec's sentence about a difference from the request, or null when the offer is what was requested. */
  readonly difference: string | null;
}

/** Asserts the offer panel has no prepared offer yet, and offers "Prepare offer". */
export async function expectNoOfferYet(page: Page): Promise<void> {
  const offer = offerPanel(page);
  await expect(offer).toBeVisible();
  await expect(factLabels(offer)).toHaveCount(0);
  await expect(mainButton(page, 'Prepare offer')).toBeVisible();
}

/** Presses "Prepare offer" and does not wait for the result: the journey asserts the notice and the figures. */
export async function pressPrepareOffer(page: Page): Promise<void> {
  await mainButton(page, 'Prepare offer').click();
}

/**
 * Asserts the prepared offer: its figures, "Quoted by core banking" with a "Simulated" label, a quote reference
 * starting "SIM-QT-", and the difference from the request (or none). Returns the quote reference.
 */
export async function expectPreparedOffer(page: Page, expected: ExpectedOffer): Promise<string> {
  const offer = offerPanel(page);
  await expect(fact(offer, 'Amount')).toHaveText(expected.amount);
  await expect(fact(offer, 'Tenor')).toHaveText(expected.tenor);
  await expect(fact(offer, 'Instalments')).toHaveText(expected.instalments);
  await expect(fact(offer, 'Total of payments')).toHaveText(expected.totalOfPayments);
  await expect(fact(offer, 'Processing fee')).toHaveText(expected.processingFee);
  await expect(simulatedNote(offer, QUOTED_BY_CORE)).toBeVisible();

  const reference = fact(offer, 'Quote reference');
  await expect(reference).toHaveText(QUOTE_REFERENCE);
  if (expected.difference === null) {
    // "No difference from the request": no sentence about one, whatever its wording.
    await expect(offer.getByText(/differs from the request/i)).toHaveCount(0);
  } else {
    await expect(offer.getByText(expected.difference, { exact: true })).toBeVisible();
  }
  return (await reference.innerText()).trim();
}

/** The statement that the borrower accepted: a checkbox in the "Record acceptance" form. */
function borrowerStatement(page: Page): Locator {
  return mainArea(page)
    .getByRole('form', { name: 'Record acceptance', exact: true })
    .getByRole('checkbox', { name: 'The borrower accepted this offer.', exact: true });
}

/** Waits until the "Record acceptance" form takes clicks, then presses "Record acceptance and e-signature". */
export async function pressRecordAcceptance(page: Page): Promise<void> {
  await waitUntilHydrated(page, 'Record acceptance');
  await mainButton(page, 'Record acceptance and e-signature').click();
}

/** Asserts that pressing the action without the borrower's statement shows the required message and opens no confirmation. */
export async function expectStatementRequired(page: Page): Promise<void> {
  await expect(borrowerStatement(page)).not.toBeChecked();
  await expect(mainArea(page).getByRole('alert').filter({ hasText: STATEMENT_REQUIRED })).toHaveCount(1);
  await expect(openDialog(page)).toHaveCount(0);
}

/** States that the borrower accepted the offer. */
export async function stateBorrowerAccepted(page: Page): Promise<void> {
  await borrowerStatement(page).check();
  await expect(borrowerStatement(page)).toBeChecked();
}

/**
 * Asserts the acceptance confirmation shows the spec's figures sentence in full, and the difference line when
 * the offer differs from the request. Returns the dialog.
 */
export async function expectAcceptanceConfirmation(
  page: Page,
  expected: { readonly figures: string; readonly difference: string | null },
): Promise<Locator> {
  const dialog = openDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(expected.figures, { exact: true })).toBeVisible();
  if (expected.difference === null) {
    await expect(dialog.getByText(/^Differs from the request/)).toHaveCount(0);
  } else {
    await expect(dialog.getByText(expected.difference, { exact: true })).toBeVisible();
  }
  return dialog;
}

/** Confirms the open dialog. */
export async function confirmOpenDialog(page: Page): Promise<void> {
  await confirmButton(openDialog(page)).click();
}

/**
 * Asserts the acceptance block: "Accepted by <borrower>, recorded by <recorder>", a signature reference
 * starting "SIM-ES-" and the "Simulated e-signature" label. Returns the signature reference.
 */
export async function expectAcceptance(
  page: Page,
  expected: { readonly borrower: string; readonly recorder: string },
): Promise<string> {
  const acceptance = afterHeading(offerPanel(page), 'Acceptance');
  await expect(acceptance.getByText(`Accepted by ${expected.borrower}, recorded by ${expected.recorder}`, { exact: true })).toBeVisible();
  await expect(simulatedNote(acceptance, SIMULATED_E_SIGNATURE)).toBeVisible();

  const line = acceptance.getByText(/^Signature reference /);
  await expect(line).toHaveCount(1);
  const reference = line.locator('span');
  await expect(reference).toHaveText(SIGNATURE_REFERENCE);
  return (await reference.innerText()).trim();
}
