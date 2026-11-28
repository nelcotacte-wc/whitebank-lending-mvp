import { formatPesos, mismatchFieldsText, type ServiceUnavailableCause } from '@whitebank-lending-mvp/core';

/** The last four digits of a synthetic account number: the most staff words and history ever show of it. */
export function maskedDestination(destinationAccount: string): string {
  return destinationAccount.slice(-4);
}

/**
 * The history entry's reason for OFFER_ACCEPTED to BOOKING_PENDING_CHECK (design D3), naming the
 * destination by its last four digits only: "Booking submitted for check. Payout to synthetic
 * account ending 0401."
 */
export function bookingSubmittedReason(destinationAccount: string): string {
  return `Booking submitted for check. Payout to synthetic account ending ${maskedDestination(destinationAccount)}.`;
}

// The reasons below are the history entries' wording (loan-booking and loan-disbursement specs). They name
// the cause and the references, never a person: the structured actor on the entry says who acted.

/** BOOKING_PENDING_CHECK to BOOKED: "Checked and booked. Loan account SIM-LA-000001 (Simulated core banking)." */
export function bookingCheckedReason(accountNumber: string, provider: string): string {
  return `Checked and booked. Loan account ${accountNumber} (${provider}).`;
}

/**
 * BOOKING_FAILED to BOOKED by a retry: "Booking retried with the same key; the earlier check stands. Loan account
 * SIM-LA-000001 (Simulated core banking)." It names no person: the entry's structured actor is the retrier.
 */
export function bookingRetriedReason(accountNumber: string, provider: string): string {
  return `Booking retried with the same key; the earlier check stands. Loan account ${accountNumber} (${provider}).`;
}

/** A failed book attempt that the core gave no answer to: its cause, and whether anything was created. */
export function bookingUnavailableReason(cause: ServiceUnavailableCause): string {
  return cause === 'outage'
    ? 'Core banking (simulated) is unavailable (outage); no account was created.'
    : 'Core banking (simulated) did not answer in time (timeout); the outcome is unknown. A retry with the same key is safe.';
}

/** The core refused the booking: its code, and the account it already holds when it named one. */
export function bookingRejectedReason(code: string, accountNumber: string | null): string {
  const account = accountNumber === null ? '' : `, account ${accountNumber}`;
  return `Core banking (simulated) refused the booking (${code}${account}).`;
}

/** The booked account differs from the accepted offer, naming the fields in staff words. */
export function bookingMismatchReason(fields: readonly string[], accountNumber: string): string {
  return `The booked account doesn't match the accepted offer (${mismatchFieldsText(fields)}). Account ${accountNumber}.`;
}

/** BOOKED to DISBURSED: "Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference SIM-DB-000001 (Simulated disbursement)." */
export function payoutDisbursedReason(netAmount: string, processingFee: string, reference: string, provider: string): string {
  return `Disbursed ${formatPesos(netAmount)} net of the ${formatPesos(processingFee)} processing fee. Reference ${reference} (${provider}).`;
}
