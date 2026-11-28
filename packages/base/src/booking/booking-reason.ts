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
