import { BOOKING_PAYOUT_COMPLETED_BY_ANOTHER, type BookingActionResult, type Principal } from '@whitebank-lending-mvp/core';
import type { BookingAttempt } from './booking-attempt.entity';
import type { BookingRequestOutcome } from './booking-request-outcome.entity';
import { type StaffDirectory, toBookingAttemptView } from './booking-view';

/**
 * A check's, booking retry's or payout retry's own result, rebuilt from the append-only records that request
 * wrote (design D4 step 7, D8): its attempts, oldest first, and its request-outcome row when its payout found
 * the case already disbursed. The response is built this way for the first answer and for every replay, so they
 * are the same.
 *
 * `status` and `version` come from the last record the request wrote: its outcome row if it has one (the
 * booking's own version, not the later one another request made), otherwise its newest attempt.
 */
export function bookingActionResult(
  applicationId: string,
  attempts: readonly BookingAttempt[],
  outcome: BookingRequestOutcome | null,
  directory: StaffDirectory,
): BookingActionResult {
  const ordered = [...attempts].sort((a, b) => a.sequence - b.sequence);
  const newestAttempt = ordered[ordered.length - 1];
  const last = outcome ?? newestAttempt;
  if (last === undefined) {
    // A request that returns a result wrote at least one record, so this is a defect.
    throw new Error('A booking action has no record to build its result from');
  }
  return {
    applicationId,
    status: last.resultingStatus,
    version: last.resultingVersion,
    outcome: ordered.map((attempt) => toBookingAttemptView(attempt, directory)),
    ...(outcome ? { payout: BOOKING_PAYOUT_COMPLETED_BY_ANOTHER } : {}),
  };
}

/** The caller is always the user whose attempts these are (a replay is refused for any other user), so the directory is just them. */
export function requestResult(
  principal: Principal,
  applicationId: string,
  attempts: readonly BookingAttempt[],
  outcome: BookingRequestOutcome | null,
): BookingActionResult {
  const directory: StaffDirectory = new Map([[principal.userId, { displayName: principal.displayName, role: principal.role }]]);
  return bookingActionResult(applicationId, attempts, outcome, directory);
}
