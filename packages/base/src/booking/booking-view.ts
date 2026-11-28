import type { LoanAccount } from '@whitebank-lending-mvp/contracts';
import {
  ApplicationStatus,
  BookingAttemptKind,
  BookingAttemptOutcome,
  BookingAttemptRequestKind,
  type BookingAttemptView,
  type BookingView,
  type DisbursementView,
  formatAmount,
  formatAmountOrNull,
  type LoanAccountDetailView,
  type LoanAccountView,
  type MismatchField,
  type MoneyDecimal,
  type ReviewActorView,
  Role,
  ROLE_LABELS,
  type ServiceUnavailableCause,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import type { BookingAttempt } from './booking-attempt.entity';
import type { BookingCheck } from './booking-check.entity';
import type { Booking } from './booking.entity';
import { offerNetProceeds } from './net-proceeds';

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

/** The figures of the accepted offer that the booking view derives the payout from. */
export interface BookingOfferFigures {
  readonly amount: MoneyDecimal;
  readonly processingFee: MoneyDecimal;
}

/**
 * The booking as the case page and a submit's response show it. The maker is always loan operations
 * and the checker a supervisor: the transition rows allow no other role. A submit's own result has no
 * check and no attempts, so a replay passes none and rebuilds it exactly.
 *
 * `viewerIsMaker` compares the viewer's user id with the booking's maker id, never names. The net proceeds
 * and the fee come from the accepted offer's figures through the function the payout uses, so what staff
 * see before the check is what the payout is made from.
 */
export function toBookingView(
  booking: Booking,
  directory: StaffDirectory,
  check: BookingCheck | null,
  attempts: readonly BookingAttempt[],
  offer: BookingOfferFigures,
  viewerId: string,
): BookingView {
  const payout = offerNetProceeds(offer);
  return {
    id: booking.id,
    maker: actorView(directory, booking.makerId, Role.LoanOperations),
    checker: check ? actorView(directory, check.checkerId, Role.LoanOperationsSupervisor) : null,
    destinationAccount: booking.destinationAccount,
    createdAt: booking.createdAt.toISOString(),
    checkedAt: check ? check.createdAt.toISOString() : null,
    attempts: [...attempts].sort((a, b) => a.sequence - b.sequence).map((attempt) => toBookingAttemptView(attempt, directory)),
    viewerIsMaker: booking.makerId === viewerId,
    netProceeds: payout.netAmount,
    processingFee: payout.processingFee,
  };
}

/**
 * The provider label of a payout. The attempt rows keep the reference and the amount but not the provider's
 * name, so the label is written here once; it is the name the simulated payout service answers with.
 */
export const PAYOUT_PROVIDER_LABEL = 'Simulated disbursement';

/**
 * The loan account number a case's attempts hold, or null when none is stored (design D9): the successful book
 * attempt's, for a BOOKED or DISBURSED case, and the newest book attempt's for a BOOKING_FAILED case when it
 * ended `rejected` or `mismatch` and named an account. Other statuses read no account.
 */
export function storedAccountNumber(status: ApplicationStatus, attempts: readonly BookingAttempt[]): string | null {
  const bookAttempts = attempts.filter((attempt) => attempt.kind === BookingAttemptKind.Book).sort((a, b) => b.sequence - a.sequence);
  if (status === ApplicationStatus.Booked || status === ApplicationStatus.Disbursed) {
    return bookAttempts.find((attempt) => attempt.outcome === BookingAttemptOutcome.Succeeded)?.loanAccountNumber ?? null;
  }
  if (status === ApplicationStatus.BookingFailed) {
    const latest = bookAttempts[0];
    const namesAccount = latest?.outcome === BookingAttemptOutcome.Rejected || latest?.outcome === BookingAttemptOutcome.Mismatch;
    return namesAccount ? (latest?.loanAccountNumber ?? null) : null;
  }
  return null;
}

/** The core's account as the case page shows it: every figure and line as the core holds it, labelled simulated. */
export function toLoanAccountDetailView(account: LoanAccount): LoanAccountDetailView {
  return {
    accountNumber: account.accountNumber,
    principal: account.principal,
    tenorMonths: account.tenorMonths,
    monthlyAddOnRatePercent: toDecimal(account.monthlyAddOnRatePercent).toFixed(4),
    processingFeeRatePercent: toDecimal(account.processingFeeRatePercent).toFixed(4),
    interest: account.interest,
    totalOfPayments: account.totalOfPayments,
    processingFee: account.processingFee,
    valueDate: account.valueDate,
    maturityDate: account.maturityDate,
    schedule: account.schedule.map((line) => ({
      instalmentNumber: line.instalmentNumber,
      dueDate: line.dueDate,
      instalment: line.instalment,
      principalPart: line.principalPart,
      interestPart: line.interestPart,
    })),
    provider: account.provider,
    simulated: true,
  };
}

/** The read answered: the account. */
export function toAvailableLoanAccount(account: LoanAccount): LoanAccountView {
  return { status: 'available', account: toLoanAccountDetailView(account) };
}

/** The read did not answer: why, and the account number that is booked. */
export function toUnavailableLoanAccount(cause: ServiceUnavailableCause, accountNumber: string): LoanAccountView {
  return { status: 'unavailable', cause, accountNumber };
}

/**
 * The payout once the service made it: from the booking's successful payout attempt and the booking's
 * destination. Null when there is none. The time is the attempt's, the moment the payout was stored.
 */
export function toDisbursementView(booking: Pick<Booking, 'destinationAccount'>, attempts: readonly BookingAttempt[]): DisbursementView | null {
  const payout = attempts.find((attempt) => attempt.kind === BookingAttemptKind.Disburse && attempt.outcome === BookingAttemptOutcome.Succeeded);
  if (!payout) {
    return null;
  }
  if (
    payout.disbursementReference === null ||
    payout.loanAccountNumber === null ||
    payout.netAmount === null ||
    payout.processingFee === null
  ) {
    // A successful payout attempt always stores all four (the payout step writes them together), so this is a defect.
    throw new Error('The successful payout attempt is missing its reference, account number or figures');
  }
  return {
    reference: payout.disbursementReference,
    accountNumber: payout.loanAccountNumber,
    netAmount: formatAmount(payout.netAmount),
    processingFeeDeducted: formatAmount(payout.processingFee),
    destinationAccount: booking.destinationAccount,
    disbursedAt: payout.createdAt.toISOString(),
    provider: PAYOUT_PROVIDER_LABEL,
    simulated: true,
  };
}
