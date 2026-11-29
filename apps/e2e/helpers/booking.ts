import { expect, type Locator, type Page } from '@playwright/test';
import { afterHeading, fact } from './case-page';
import { mainArea, mainButton, openDialog, panel, waitUntilHydrated } from './main-area';

// The booking panel (loan operations submits), the check panel (a different supervisor checks) and their
// confirmations. Each helper takes the expected values from the journey, which takes them from the spec:
// this file holds no figure. Controls are found inside `main` by role and name. The booking retry and the
// booking exceptions list are in `booking-failure.ts`.

const BOOKING_PANEL = 'Booking';
const CHECK_PANEL = 'Booking pending check';
const MAKER_LINE = 'You prepared this booking; a different user must check it.';
const DESTINATION_FIELD = 'Destination account Synthetic';

/** The figures a booking shows, as the page words them. The journey takes them from the spec. */
export interface ExpectedBookingFigures {
  /** For example "₱150,000.00 over 24 months". */
  readonly amountAndTerm: string;
  /** For example "24 × ₱8,050.00". */
  readonly instalments: string;
  readonly processingFee: string;
  readonly netProceeds: string;
}

async function expectBookingFigures(scope: Locator, expected: ExpectedBookingFigures): Promise<void> {
  await expect(fact(scope, 'Amount')).toHaveText(expected.amountAndTerm);
  await expect(fact(scope, 'Instalments')).toHaveText(expected.instalments);
  await expect(fact(scope, 'Processing fee')).toHaveText(expected.processingFee);
  await expect(fact(scope, 'Net proceeds')).toHaveText(expected.netProceeds);
}

/**
 * Asserts the booking panel of an OFFER_ACCEPTED case: the checklist with all three items done, the third
 * naming the signature reference the acceptance showed, the figures to book (amount and term, instalments, fee and
 * net proceeds), and a destination field labelled "Synthetic" with the "Submit booking for check" action. The
 * "Quoted by core banking" label is the offer panel's in the spec (loan-offer), asserted in `offer.ts`; the booking
 * panel's own copy of it is not asserted here.
 */
export async function expectBookingPanel(
  page: Page,
  expected: { readonly signatureReference: string; readonly figures: ExpectedBookingFigures },
): Promise<void> {
  const booking = panel(page, BOOKING_PANEL);
  await expect(booking).toBeVisible();

  const items = afterHeading(booking, 'Before booking').getByRole('listitem');
  await expect(items).toHaveCount(3);
  for (const item of await items.all()) {
    await expect(item.getByText('Done:', { exact: true })).toBeVisible();
    await expect(item.getByText('Not done:', { exact: true })).toHaveCount(0);
  }
  await expect(items.nth(2)).toContainText(expected.signatureReference);

  await expectBookingFigures(booking, expected.figures);
  await expect(destinationField(page)).toBeVisible();
  await expect(mainButton(page, 'Submit booking for check')).toBeVisible();
}

/** The destination account field, named with its "Synthetic" label. */
export function destinationField(page: Page): Locator {
  return mainArea(page).getByRole('textbox', { name: DESTINATION_FIELD, exact: true });
}

/** Waits until the booking form takes input, types the destination account once and asserts it was kept. */
export async function enterDestination(page: Page, account: string): Promise<void> {
  await waitUntilHydrated(page, 'Submit booking');
  await destinationField(page).fill(account);
  await expect(destinationField(page)).toHaveValue(account);
}

/** Presses "Submit booking for check". */
export async function pressSubmitBooking(page: Page): Promise<void> {
  await mainButton(page, 'Submit booking for check').click();
}

/** Asserts the open confirmation shows the spec's sentence in full. Returns the dialog. */
export async function expectConfirmationText(page: Page, sentence: string): Promise<Locator> {
  const dialog = openDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(sentence, { exact: true })).toBeVisible();
  return dialog;
}

/**
 * Asserts the check panel as the supervisor sees it: who prepared the booking, the figures with the net
 * proceeds, and the destination labelled "Synthetic".
 */
export async function expectCheckPanel(
  page: Page,
  expected: { readonly maker: string; readonly figures: ExpectedBookingFigures; readonly destination: string },
): Promise<void> {
  const check = panel(page, CHECK_PANEL);
  await expect(check).toBeVisible();
  await expect(fact(check, 'Prepared by')).toHaveText(expected.maker);
  await expectBookingFigures(check, expected.figures);

  const destination = fact(check, 'Destination account');
  await expect(destination.getByText(expected.destination, { exact: true })).toBeVisible();
  await expect(destination.getByText('Synthetic', { exact: true })).toBeVisible();
}

/** Presses the check action ("Check, book and disburse") and asserts it is there to press. */
export async function pressCheck(page: Page): Promise<void> {
  await mainButton(page, 'Check, book and disburse').click();
}

/**
 * Asserts the maker's view of a booking pending check: no check action, and the line "You prepared this
 * booking; a different user must check it.". The panel holds no button at all, so no differently named
 * check action can hide there, and the page has no button named like the check action either.
 */
export async function expectNoCheckAction(page: Page): Promise<void> {
  const check = panel(page, CHECK_PANEL);
  await expect(check).toBeVisible();
  await expect(check.getByText(MAKER_LINE, { exact: true })).toBeVisible();
  await expect(check.getByRole('button')).toHaveCount(0);
  await expect(mainButton(page, 'Check, book and disburse')).toHaveCount(0);
}
