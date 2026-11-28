import {
  BookingAttemptRequestKind,
  type BookingAttemptView,
  type BookingView,
  formatAmountOrNull,
  type MismatchField,
  type ReviewActorView,
  Role,
  ROLE_LABELS,
} from '@whitebank-lending-mvp/core';
import type { BookingAttempt } from './booking-attempt.entity';
import type { BookingCheck } from './booking-check.entity';
import type { Booking } from './booking.entity';

// Pure mapping from the stored booking rows to the API views of packages/core. No I/O.

/** Shown when a staff user's name cannot be found. Staff users are never deleted, so this is a safeguard. */
const UNKNOWN_STAFF_NAME = 'Unknown staff user';

/** A staff user as the booking views name them: the name and the role they hold now. */
export interface StaffReference {
  readonly displayName: string;
  readonly role: Role;
}

/** Staff users by id. */
export type StaffDirectory = ReadonlyMap<string, StaffReference>;

function actorView(directory: StaffDirectory, userId: string, role: Role): ReviewActorView {
  return { displayName: directory.get(userId)?.displayName ?? UNKNOWN_STAFF_NAME, roleLabel: ROLE_LABELS[role] };
}

/**
 * The role an attempt's request is made in. A check is the supervisor's and a booking retry is loan
 * operations', whatever role the user holds now. A payout retry can be either, so it takes the role
 * the user holds now.
 */
function attemptRole(attempt: BookingAttempt, directory: StaffDirectory): Role {
  switch (attempt.requestKind) {
    case BookingAttemptRequestKind.Check:
      return Role.LoanOperationsSupervisor;
    case BookingAttemptRequestKind.BookingRetry:
      return Role.LoanOperations;
    case BookingAttemptRequestKind.PayoutRetry:
      return directory.get(attempt.triggeredBy)?.role ?? Role.LoanOperations;
  }
}

export function toBookingAttemptView(attempt: BookingAttempt, directory: StaffDirectory): BookingAttemptView {
  return {
    sequence: attempt.sequence,
    kind: attempt.kind,
    requestKind: attempt.requestKind,
    outcome: attempt.outcome,
    unavailableCause: attempt.unavailableCause,
    rejectionCode: attempt.rejectionCode,
    mismatchFields: (attempt.mismatchFields ?? []) as MismatchField[],
    accountNumber: attempt.loanAccountNumber,
    netAmount: formatAmountOrNull(attempt.netAmount),
    processingFee: formatAmountOrNull(attempt.processingFee),
    disbursementReference: attempt.disbursementReference,
    disbursedAmount: formatAmountOrNull(attempt.disbursedAmount),
    resultingStatus: attempt.resultingStatus,
    resultingVersion: attempt.resultingVersion,
    triggeredBy: actorView(directory, attempt.triggeredBy, attemptRole(attempt, directory)),
    createdAt: attempt.createdAt.toISOString(),
  };
}

/**
 * The booking as the case page and a submit's response show it. The maker is always loan operations
 * and the checker a supervisor: the transition rows allow no other role. A submit's own result has no
 * check and no attempts, so a replay passes none and rebuilds it exactly.
 */
export function toBookingView(
  booking: Booking,
  directory: StaffDirectory,
  check: BookingCheck | null,
  attempts: readonly BookingAttempt[],
): BookingView {
  return {
    id: booking.id,
    maker: actorView(directory, booking.makerId, Role.LoanOperations),
    checker: check ? actorView(directory, check.checkerId, Role.LoanOperationsSupervisor) : null,
    destinationAccount: booking.destinationAccount,
    createdAt: booking.createdAt.toISOString(),
    checkedAt: check ? check.createdAt.toISOString() : null,
    attempts: [...attempts].sort((a, b) => a.sequence - b.sequence).map((attempt) => toBookingAttemptView(attempt, directory)),
  };
}
