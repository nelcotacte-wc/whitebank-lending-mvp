import { Inject, Injectable } from '@nestjs/common';
import {
  CORE_BANKING_PORT,
  type CoreBankingPort,
  type CreateLoanAccountRequest,
  type LoanAccount,
  ServiceRejectedError,
} from '@whitebank-lending-mvp/contracts';
import {
  ApplicationStatus,
  type BookingActionRequest,
  BookingAttemptOutcome,
  formatAmount,
  type MismatchField,
  type Principal,
  type ServiceUnavailableCause,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import type { Application } from '../applications/application.entity';
import { callWithDeadline } from '../decisioning/port-deadline';
import { SERVICE_TIMEOUT_MS } from '../decisioning/service-caller';
import type { Offer } from '../offers/offer.entity';
import type { NewBookingAttempt } from './booking-attempts.repository';
import { compareBookedAccount } from './booking-comparison';
import { bookingCheckedReason, bookingMismatchReason, bookingRejectedReason, bookingUnavailableReason } from './booking-reason';
import type { Booking } from './booking.entity';
import { netProceeds } from './net-proceeds';

/** What the core's answer to a booking means for the case (design D4 step 3). */
export type CoreBookAnswer =
  | {
      readonly outcome: typeof BookingAttemptOutcome.Succeeded;
      readonly account: LoanAccount;
      /** Account principal minus the account's processing fee, and that fee: stored on the attempt (design D5). */
      readonly netAmount: string;
      readonly processingFee: string;
    }
  | { readonly outcome: typeof BookingAttemptOutcome.Unavailable; readonly cause: ServiceUnavailableCause }
  | { readonly outcome: typeof BookingAttemptOutcome.Rejected; readonly code: string; readonly existingAccountNumber: string | null }
  | { readonly outcome: typeof BookingAttemptOutcome.Mismatch; readonly fields: readonly MismatchField[]; readonly account: LoanAccount };

/** What the check and the booking retry hand the transaction that stores the core's answer: the request and the answer it got. */
export interface BookAnswerToStore {
  readonly principal: Principal;
  readonly application: Application;
  readonly booking: Booking;
  readonly request: BookingActionRequest;
  readonly idempotencyKey: string;
  readonly fingerprint: string;
  readonly answer: CoreBookAnswer;
}

/**
 * The request to the core, built only from stored records: the booking's server key B and the accepted
 * offer's figures, with the case and the applicant as opaque references (design D4 step 2, assumption 4b-3).
 * The same stored records always give the same request, so a retry is byte-identical to the checked one.
 */
export function loanAccountRequestFor(
  tenantId: string,
  application: { readonly id: string; readonly applicantId: string },
  booking: Pick<Booking, 'bookingKey'>,
  offer: Offer,
): CreateLoanAccountRequest {
  return {
    tenantId,
    idempotencyKey: booking.bookingKey,
    externalReference: application.id,
    borrowerReference: application.applicantId,
    principal: formatAmount(offer.amount),
    tenorMonths: offer.tenorMonths,
    monthlyAddOnRatePercent: offer.monthlyAddOnRate.toFixed(4),
    processingFeeRatePercent: offer.processingFeeRate.toFixed(4),
  };
}

/**
 * The columns of the book attempt for an answer. The caller adds the booking, sequence, actor, request and
 * resulting status and version.
 */
export function bookAttemptColumns(
  answer: CoreBookAnswer,
): Pick<
  NewBookingAttempt,
  'outcome' | 'unavailableCause' | 'rejectionCode' | 'mismatchFields' | 'loanAccountNumber' | 'processingFee' | 'netAmount'
> {
  switch (answer.outcome) {
    case BookingAttemptOutcome.Succeeded:
      return {
        outcome: answer.outcome,
        loanAccountNumber: answer.account.accountNumber,
        processingFee: toDecimal(answer.processingFee),
        netAmount: toDecimal(answer.netAmount),
      };
    case BookingAttemptOutcome.Unavailable:
      return { outcome: answer.outcome, unavailableCause: answer.cause };
    case BookingAttemptOutcome.Rejected:
      return { outcome: answer.outcome, rejectionCode: answer.code, loanAccountNumber: answer.existingAccountNumber };
    case BookingAttemptOutcome.Mismatch:
      return { outcome: answer.outcome, mismatchFields: answer.fields, loanAccountNumber: answer.account.accountNumber };
  }
}

/** The status the case has after a book attempt with this answer: BOOKED when the account agreed, otherwise BOOKING_FAILED. */
export const statusAfterBook = (answer: CoreBookAnswer): typeof ApplicationStatus.Booked | typeof ApplicationStatus.BookingFailed =>
  answer.outcome === BookingAttemptOutcome.Succeeded ? ApplicationStatus.Booked : ApplicationStatus.BookingFailed;

/** The history entry's reason for the move the answer causes: BOOKED on success, otherwise BOOKING_FAILED with the cause. */
export function checkReasonFor(answer: CoreBookAnswer): string {
  switch (answer.outcome) {
    case BookingAttemptOutcome.Succeeded:
      return bookingCheckedReason(answer.account.accountNumber, answer.account.provider);
    case BookingAttemptOutcome.Unavailable:
      return bookingUnavailableReason(answer.cause);
    case BookingAttemptOutcome.Rejected:
      return bookingRejectedReason(answer.code, answer.existingAccountNumber);
    case BookingAttemptOutcome.Mismatch:
      return bookingMismatchReason(answer.fields, answer.account.accountNumber);
  }
}

/**
 * The booking call to the simulated core, shared by the check and the booking retry (design D4, D7). It runs
 * outside any transaction, through `callWithDeadline`, so every call carries an AbortSignal (G-14).
 */
@Injectable()
export class CoreBookingCall {
  constructor(
    @Inject(CORE_BANKING_PORT) private readonly core: CoreBankingPort,
    @Inject(SERVICE_TIMEOUT_MS) private readonly timeoutMs: number,
  ) {}

  /**
   * Asks the core to open the account and classifies what it answers: succeeded (it agrees with the offer),
   * mismatch (it answered, with differing figures), rejected (it refused; the existing account for
   * ALREADY_BOOKED) or unavailable (outage, or no answer in time).
   *
   * @throws Error for anything else (a bug), never mapped to an outcome.
   */
  async book(request: CreateLoanAccountRequest, offer: Offer): Promise<CoreBookAnswer> {
    let outcome;
    try {
      outcome = await callWithDeadline(this.timeoutMs, (options) => this.core.createLoanAccount(request, options));
    } catch (error) {
      if (error instanceof ServiceRejectedError) {
        return { outcome: BookingAttemptOutcome.Rejected, code: error.code, existingAccountNumber: error.details.existingReference ?? null };
      }
      throw error;
    }
    if (outcome.status === 'unavailable') {
      return { outcome: BookingAttemptOutcome.Unavailable, cause: outcome.cause };
    }
    const account = outcome.result;
    const fields = compareBookedAccount(offer, account);
    if (fields.length > 0) {
      return { outcome: BookingAttemptOutcome.Mismatch, fields, account };
    }
    return { outcome: BookingAttemptOutcome.Succeeded, account, ...netProceeds(account) };
  }
}
