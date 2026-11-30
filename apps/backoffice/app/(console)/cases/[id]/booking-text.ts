import {
  type ApplicationDetail,
  ApplicationStatus,
  BOOKING_EXCEPTION_LABELS,
  BOOKING_MESSAGES,
  BookingAttemptKind,
  BookingAttemptOutcome,
  type BookingAttemptView,
  type BookingView,
  type OfferView,
  type ServiceUnavailableCause,
} from '@whitebank-lending-mvp/core/api';
import { offerInstalmentsText, pesos } from '@whitebank-lending-mvp/ui';
import { termsText } from './review-text';

// The sentences of the booking, check, failure and payout panels and their confirmations that belong to the console
// alone. The refusal and failure wording is the API package's (BOOKING_MESSAGES). Amounts, net proceeds and fees are
// decimal strings the API sends, shown through the shared pesos; nothing here does arithmetic.

/** "₱147,000.00 (net of the ₱3,000.00 processing fee) is paid to synthetic account 100200300401". */
function netPaidText(booking: Pick<BookingView, 'destinationAccount' | 'netProceeds' | 'processingFee'>): string {
  return `${pesos(booking.netProceeds)} (net of the ${pesos(booking.processingFee)} processing fee) is paid to synthetic account ${booking.destinationAccount}`;
}

/** "Net proceeds ₱147,000.00 after the ₱3,000.00 processing fee", from the figures the API sends. */
function netAfterFeeText(figures: Pick<OfferView, 'netProceeds' | 'processingFee'>): string {
  return `Net proceeds ${pesos(figures.netProceeds)} after the ${pesos(figures.processingFee)} processing fee`;
}

/** "₱150,000.00 over 24 months, 24 × ₱8,050.00". */
function figuresText(offer: OfferView): string {
  return `${termsText(offer.amount, offer.tenorMonths)}, ${offerInstalmentsText(offer)}`;
}

/**
 * "Submit booking for Maria Santos: ₱150,000.00 over 24 months, 24 × ₱8,050.00. Net proceeds ₱147,000.00 after
 * the ₱3,000.00 processing fee, paid to synthetic account 100200300401. A loan operations supervisor must check it."
 */
export function submitConfirmationText(applicantName: string, offer: OfferView, destinationAccount: string): string {
  return (
    `Submit booking for ${applicantName}: ${figuresText(offer)}. ` +
    `${netAfterFeeText(offer)}, paid to synthetic account ${destinationAccount}. ` +
    'A loan operations supervisor must check it.'
  );
}

/**
 * "Book and disburse? Core banking (simulated) opens the loan account for ₱150,000.00 over 24 months, and
 * ₱147,000.00 (net of the ₱3,000.00 processing fee) is paid to synthetic account 100200300401 (Simulated
 * disbursement). Prepared by Marco Bautista."
 */
export function checkConfirmationText(
  offer: Pick<OfferView, 'amount' | 'tenorMonths'>,
  booking: Pick<BookingView, 'destinationAccount' | 'maker' | 'netProceeds' | 'processingFee'>,
): string {
  return (
    `Book and disburse? Core banking (simulated) opens the loan account for ${termsText(offer.amount, offer.tenorMonths)}, ` +
    `and ${netPaidText(booking)} (Simulated disbursement). Prepared by ${booking.maker.displayName}.`
  );
}

export const RETRY_BOOKING_CONFIRMATION =
  'The booking is retried with the same key as the check. Core banking (simulated) cannot create a second account for this application.';

/** "₱147,000.00 (net of the ₱3,000.00 processing fee) is paid to synthetic account 100200300401 (Simulated disbursement)." */
export function retryDisbursementConfirmationText(
  booking: Pick<BookingView, 'destinationAccount' | 'netProceeds' | 'processingFee'>,
): string {
  return `${netPaidText(booking)} (Simulated disbursement).`;
}

export const RETRY_DISBURSEMENT_CONFIRMATION = 'The payout is retried with the same key, so it cannot pay twice.';

/**
 * Whether the case page has a disbursement section: a booked case (payout pending or failed) and a disbursed one.
 * Lives here, not in the client panel, because the server-rendered case page calls it.
 */
export function showsDisbursementPanel(application: Pick<ApplicationDetail, 'status' | 'disbursement'>): boolean {
  return application.status === ApplicationStatus.Booked || application.disbursement !== null;
}

/** The attempts of one kind, oldest first as the API sends them. */
export function attemptsOfKind(booking: BookingView | null, kind: BookingAttemptKind): readonly BookingAttemptView[] {
  return booking === null ? [] : booking.attempts.filter((attempt) => attempt.kind === kind);
}

/** The latest attempt of a kind, or null when there is none. */
export function latestAttempt(booking: BookingView | null, kind: BookingAttemptKind): BookingAttemptView | null {
  return attemptsOfKind(booking, kind).at(-1) ?? null;
}

/**
 * The cause of an `unavailable` attempt. The API client refuses such an attempt without one, so a missing cause is a
 * defect to surface, not a reason to guess "outage" and tell the person no account was created.
 */
function unavailableCauseOf(attempt: BookingAttemptView): ServiceUnavailableCause {
  if (attempt.unavailableCause === null) {
    throw new Error(`Attempt ${attempt.sequence} is unavailable but names no cause.`);
  }
  return attempt.unavailableCause;
}

/** The words for a failed booking's latest attempt, from the API package's BOOKING_MESSAGES. */
export function bookingFailureMessage(attempt: BookingAttemptView | null): string {
  if (attempt === null) {
    return BOOKING_MESSAGES.bookingFailedNoAttempt;
  }
  switch (attempt.outcome) {
    case BookingAttemptOutcome.Unavailable:
      return BOOKING_MESSAGES.bookingUnavailable(unavailableCauseOf(attempt));
    case BookingAttemptOutcome.Rejected:
      return BOOKING_MESSAGES.bookingRejected(attempt.rejectionCode, attempt.accountNumber);
    case BookingAttemptOutcome.Mismatch:
      return BOOKING_MESSAGES.bookingMismatch(attempt.mismatchFields, attempt.accountNumber);
    case BookingAttemptOutcome.Succeeded:
      return 'Booked.';
  }
}

/**
 * The payout status of a BOOKED case: "Booked, payout not started." and the retry sentence when no payout was
 * tried, otherwise "Booked, not yet disbursed." and the latest cause. The labels are the booking exceptions list's
 * (BOOKING_EXCEPTION_LABELS), so a row and its case page read alike.
 */
export function payoutStatusText(attempt: BookingAttemptView | null): { readonly label: string; readonly message: string } {
  if (attempt === null) {
    return { label: BOOKING_EXCEPTION_LABELS.payout_not_started, message: BOOKING_MESSAGES.payoutNotStarted };
  }
  const label = BOOKING_EXCEPTION_LABELS.payout_failed;
  switch (attempt.outcome) {
    case BookingAttemptOutcome.Unavailable:
      return { label, message: BOOKING_MESSAGES.payoutUnavailable(unavailableCauseOf(attempt)) };
    case BookingAttemptOutcome.Rejected:
      return { label, message: BOOKING_MESSAGES.payoutRejected(attempt.rejectionCode) };
    case BookingAttemptOutcome.Mismatch:
      return { label, message: BOOKING_MESSAGES.payoutMismatch(attempt.mismatchFields, attempt.accountNumber) };
    case BookingAttemptOutcome.Succeeded:
      return { label, message: 'The payout succeeded.' };
  }
}

/**
 * Whether calling again can help a BOOKING_FAILED or BOOKED case, from the latest attempt's cause, whoever is viewing
 * (the API's `actions.retry*` also depend on the viewer's role, so they cannot say what the case waits for). Mirrors the
 * API's read rules: only an `unavailable` attempt is retried, and a booked case with no payout attempt yet.
 */
export function retryHelps(application: Pick<ApplicationDetail, 'status' | 'booking'>): boolean {
  const { status, booking } = application;
  if (status === ApplicationStatus.Booked) {
    const payout = latestAttempt(booking, BookingAttemptKind.Disburse);
    return payout === null || payout.outcome === BookingAttemptOutcome.Unavailable;
  }
  return latestAttempt(booking, BookingAttemptKind.Book)?.outcome === BookingAttemptOutcome.Unavailable;
}
