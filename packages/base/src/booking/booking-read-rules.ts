import {
  ApplicationStatus,
  BOOKING_EXCEPTION_LABELS,
  BookingAttemptKind,
  BookingAttemptOutcome,
  type BookingExceptionCauseView,
  BookingExceptionKind,
  type BookingExceptionView,
  bookingAttemptCauseText,
  type MismatchField,
  Role,
} from '@whitebank-lending-mvp/core';
import type { BookingAttempt } from './booking-attempt.entity';

// Pure read rules for the booking and payout attempts of a case (design D9, D12): what loan operations may
// retry, and how a case reads in the booking exceptions list. The API's retry endpoints decide the same
// things from the same attempts and enforce them; these only describe them for the page and the list.

/** The columns of an attempt the read rules look at. */
export type AttemptSummary = Pick<
  BookingAttempt,
  'sequence' | 'kind' | 'outcome' | 'unavailableCause' | 'rejectionCode' | 'mismatchFields'
>;

/** The newest attempt of a kind, or null when the case has none. */
export function latestAttempt<T extends Pick<BookingAttempt, 'sequence' | 'kind'>>(attempts: readonly T[], kind: BookingAttemptKind): T | null {
  let latest: T | null = null;
  for (const attempt of attempts) {
    if (attempt.kind === kind && (latest === null || attempt.sequence > latest.sequence)) {
      latest = attempt;
    }
  }
  return latest;
}

/**
 * Loan operations can retry the booking of a BOOKING_FAILED case whose latest book attempt ended
 * `unavailable`; a refusal or a mismatch is not fixed by calling again. False for every other role.
 */
export function canRetryBooking(role: Role, status: ApplicationStatus, attempts: readonly AttemptSummary[]): boolean {
  return (
    role === Role.LoanOperations &&
    status === ApplicationStatus.BookingFailed &&
    latestAttempt(attempts, BookingAttemptKind.Book)?.outcome === BookingAttemptOutcome.Unavailable
  );
}

/**
 * Loan operations can retry the payout of a BOOKED case whose latest payout attempt ended `unavailable`, or
 * that has none yet. A refused or differing payout is not retried. False for every other role.
 */
export function canRetryDisbursement(role: Role, status: ApplicationStatus, attempts: readonly AttemptSummary[]): boolean {
  if (role !== Role.LoanOperations || status !== ApplicationStatus.Booked) {
    return false;
  }
  const latest = latestAttempt(attempts, BookingAttemptKind.Disburse);
  return latest === null || latest.outcome === BookingAttemptOutcome.Unavailable;
}

function causeOf(attempt: AttemptSummary): BookingExceptionCauseView {
  const cause = {
    outcome: attempt.outcome,
    unavailableCause: attempt.unavailableCause,
    rejectionCode: attempt.rejectionCode,
    mismatchFields: (attempt.mismatchFields ?? []) as MismatchField[],
  };
  return { ...cause, text: bookingAttemptCauseText(cause) };
}

/**
 * How a case reads in the booking exceptions list, in the words of its case page: "Booking failed" with the
 * latest book attempt's cause, "Booked, not yet disbursed" when the latest payout attempt failed (for any
 * cause), "Booked, payout not started" when there is none. Null for a case that is not an exception: any
 * other status, or a BOOKED case whose latest payout attempt succeeded (it is about to be DISBURSED).
 */
export function toBookingException(status: ApplicationStatus, attempts: readonly AttemptSummary[]): BookingExceptionView | null {
  if (status === ApplicationStatus.BookingFailed) {
    const latest = latestAttempt(attempts, BookingAttemptKind.Book);
    return {
      kind: BookingExceptionKind.BookingFailed,
      label: BOOKING_EXCEPTION_LABELS.booking_failed,
      cause: latest === null || latest.outcome === BookingAttemptOutcome.Succeeded ? null : causeOf(latest),
    };
  }
  if (status !== ApplicationStatus.Booked) {
    return null;
  }
  const payout = latestAttempt(attempts, BookingAttemptKind.Disburse);
  if (payout === null) {
    return { kind: BookingExceptionKind.PayoutNotStarted, label: BOOKING_EXCEPTION_LABELS.payout_not_started, cause: null };
  }
  if (payout.outcome === BookingAttemptOutcome.Succeeded) {
    return null;
  }
  return { kind: BookingExceptionKind.PayoutFailed, label: BOOKING_EXCEPTION_LABELS.payout_failed, cause: causeOf(payout) };
}
