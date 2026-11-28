import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  DISBURSEMENT_PORT,
  type Disbursement,
  type DisbursementPort,
  type DisburseRequest,
  ServiceRejectedError,
} from '@whitebank-lending-mvp/contracts';
import {
  ApplicationStatus,
  BookingAttemptKind,
  BookingAttemptOutcome,
  type BookingAttemptRequestKind,
  formatAmount,
  type MismatchField,
  type Principal,
  type ServiceUnavailableCause,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import { DataSource, type EntityManager } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import { callWithDeadline } from '../decisioning/port-deadline';
import { SERVICE_TIMEOUT_MS } from '../decisioning/service-caller';
import { lockApplication } from './application-lock';
import type { BookingAttempt } from './booking-attempt.entity';
import { BookingAttemptsRepository, type NewBookingAttempt } from './booking-attempts.repository';
import { comparePayout } from './booking-comparison';
import { payoutDisbursedReason } from './booking-reason';
import type { Booking } from './booking.entity';

/** What the caller hands the payout step: the booking, its successful book attempt and the request making the payout. */
export interface PayoutRequest {
  /** The staff user whose request this is: the actor of the move to DISBURSED. */
  readonly principal: Principal;
  /** Holds the payout key D and the destination. */
  readonly booking: Booking;
  /** The booking's successful book attempt: the account number, and the net amount and fee stored with it (design D5). */
  readonly bookAttempt: BookingAttempt;
  readonly requestKind: BookingAttemptRequestKind;
  /** The client key of the request, stored on the attempt it makes. */
  readonly requestKey: string;
  readonly requestFingerprint: string;
  /** The case version the payout starts from: the one this request's booking left, or the one a payout retry stated. */
  readonly startVersion: number;
  /**
   * Runs first inside the payout's short transaction, before the application row is locked. A request that has
   * not stored its client key yet (a payout retry) takes the key's advisory lock here and looks the key up
   * again (design D8); it throws to abandon the payout, and the transaction rolls back with nothing stored.
   */
  readonly beforeRecord?: (manager: EntityManager) => Promise<void>;
  /**
   * Runs inside the payout's transaction once the application row is locked and the case is still BOOKED at
   * `startVersion`, before anything is stored. Only the payout retry supplies it, to re-check under the lock
   * what it checked before calling the service; it throws to abandon the payout, and nothing is stored. The
   * check and the booking retry supply none: their payout records by the existing rules.
   */
  readonly afterLock?: (manager: EntityManager) => Promise<void>;
}

export type PayoutStepResult =
  /** The attempt was stored. DISBURSED at `startVersion + 1` when it succeeded; otherwise BOOKED, unchanged. */
  | { readonly kind: 'recorded'; readonly attempt: BookingAttempt; readonly status: ApplicationStatus; readonly version: number }
  /** Another request moved the case while this payout was in flight, so nothing was stored (design D7). */
  | { readonly kind: 'case_moved' };

type PayoutAnswer =
  | { readonly outcome: typeof BookingAttemptOutcome.Succeeded; readonly disbursement: Disbursement }
  | { readonly outcome: typeof BookingAttemptOutcome.Mismatch; readonly disbursement: Disbursement; readonly fields: readonly MismatchField[] }
  | { readonly outcome: typeof BookingAttemptOutcome.Unavailable; readonly cause: ServiceUnavailableCause }
  | { readonly outcome: typeof BookingAttemptOutcome.Rejected; readonly code: string };

/** The request to the payout service, built only from stored records: key D, the stored net amount and the destination. */
export function disburseRequestFor(tenantId: string, booking: Booking, bookAttempt: BookingAttempt): DisburseRequest {
  const { netAmount, loanAccountNumber } = bookAttempt;
  if (netAmount === null || loanAccountNumber === null) {
    // A successful book attempt always stores both (database CHECK), so this is a defect.
    throw new Error('The successful book attempt has no stored account number or net amount');
  }
  return {
    tenantId,
    idempotencyKey: booking.disbursementKey,
    accountNumber: loanAccountNumber,
    amount: formatAmount(netAmount),
    destinationAccount: booking.destinationAccount,
  };
}

/**
 * The payout after a booking, shared by the check, the booking retry and the payout retry (design D5, D7).
 * It calls the payout service outside any transaction, through `callWithDeadline` (so every call carries an
 * AbortSignal, G-14), compares the payout with the booked account, then stores the result in one short
 * transaction that first locks the application row and checks the case is still at the version the payout
 * started from. A payout that succeeded stores the attempt and moves the case BOOKED to DISBURSED as the
 * requesting user. One that failed or disagreed stores the attempt only. If another request moved the case
 * meanwhile, nothing is stored and the caller decides what that means.
 */
@Injectable()
export class PayoutStep {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(DISBURSEMENT_PORT) private readonly disbursements: DisbursementPort,
    @Inject(SERVICE_TIMEOUT_MS) private readonly timeoutMs: number,
    private readonly lifecycle: ApplicationLifecycle,
    private readonly attempts: BookingAttemptsRepository,
  ) {}

  /**
   * @returns `recorded` with the stored attempt, or `case_moved` when the case is no longer BOOKED at `startVersion`.
   * @throws whatever `beforeRecord` or `afterLock` throws, with nothing stored.
   * @throws Error for anything the payout service does that is neither an answer, a refusal nor an outage (a bug).
   */
  async run(payout: PayoutRequest): Promise<PayoutStepResult> {
    const { principal, booking, bookAttempt } = payout;
    const request = disburseRequestFor(principal.tenantId, booking, bookAttempt);
    const answer = await this.callService(request);

    return this.dataSource.transaction(async (manager) => {
      await payout.beforeRecord?.(manager);
      const application = await lockApplication(manager, booking.applicationId, principal.tenantId);
      if (!application || application.status !== ApplicationStatus.Booked || application.version !== payout.startVersion) {
        return { kind: 'case_moved' } as const;
      }
      await payout.afterLock?.(manager);
      const succeeded = answer.outcome === BookingAttemptOutcome.Succeeded;
      const status = succeeded ? ApplicationStatus.Disbursed : ApplicationStatus.Booked;
      const version = succeeded ? payout.startVersion + 1 : payout.startVersion;
      const attempt = await this.attempts.record(manager, {
        tenantId: principal.tenantId,
        bookingId: booking.id,
        applicationId: booking.applicationId,
        sequence: await this.attempts.nextSequence(manager, booking.id),
        kind: BookingAttemptKind.Disburse,
        triggeredBy: principal.userId,
        requestKind: payout.requestKind,
        requestKey: payout.requestKey,
        requestFingerprint: payout.requestFingerprint,
        ...payoutAttemptColumns(answer, bookAttempt),
        resultingStatus: status,
        resultingVersion: version,
      });
      if (answer.outcome === BookingAttemptOutcome.Succeeded) {
        const { netAmount, processingFee } = figuresOf(bookAttempt);
        const moved = await this.lifecycle.move(manager, {
          applicationId: booking.applicationId,
          tenantId: principal.tenantId,
          from: ApplicationStatus.Booked,
          to: ApplicationStatus.Disbursed,
          actor: { type: 'staff', userId: principal.userId, role: principal.role },
          expectedVersion: payout.startVersion,
          reason: payoutDisbursedReason(netAmount, processingFee, answer.disbursement.reference, answer.disbursement.provider),
          changes: {
            before: { status: ApplicationStatus.Booked },
            after: { status: ApplicationStatus.Disbursed, bookingId: booking.id, attemptId: attempt.id },
          },
        });
        if (moved.version !== version) {
          throw new Error('The payout moved the case to an unexpected version');
        }
      }
      return { kind: 'recorded', attempt, status, version } as const;
    });
  }

  /** The payout call and its classification: paid and agreeing, paid but differing, refused, or no answer. */
  private async callService(request: DisburseRequest): Promise<PayoutAnswer> {
    let outcome;
    try {
      outcome = await callWithDeadline(this.timeoutMs, (options) => this.disbursements.disburse(request, options));
    } catch (error) {
      if (error instanceof ServiceRejectedError) {
        return { outcome: BookingAttemptOutcome.Rejected, code: error.code };
      }
      throw error;
    }
    if (outcome.status === 'unavailable') {
      return { outcome: BookingAttemptOutcome.Unavailable, cause: outcome.cause };
    }
    const disbursement = outcome.result;
    const fields = comparePayout(
      { netAmount: request.amount, accountNumber: request.accountNumber, destinationAccount: request.destinationAccount },
      disbursement,
    );
    if (fields.length > 0) {
      return { outcome: BookingAttemptOutcome.Mismatch, disbursement, fields };
    }
    return { outcome: BookingAttemptOutcome.Succeeded, disbursement };
  }
}

/** The net amount and fee stored on the successful book attempt, as 2-decimal strings. */
function figuresOf(bookAttempt: BookingAttempt): { netAmount: string; processingFee: string } {
  if (bookAttempt.netAmount === null || bookAttempt.processingFee === null) {
    throw new Error('The successful book attempt has no stored net amount or processing fee');
  }
  return { netAmount: formatAmount(bookAttempt.netAmount), processingFee: formatAmount(bookAttempt.processingFee) };
}

/**
 * The columns of the payout attempt for an answer. Every payout attempt carries the booked account and the
 * figures of the book attempt it follows; a payout the service made also carries its reference and amount.
 */
function payoutAttemptColumns(
  answer: PayoutAnswer,
  bookAttempt: BookingAttempt,
): Pick<
  NewBookingAttempt,
  | 'outcome'
  | 'unavailableCause'
  | 'rejectionCode'
  | 'mismatchFields'
  | 'loanAccountNumber'
  | 'processingFee'
  | 'netAmount'
  | 'disbursementReference'
  | 'disbursedAmount'
> {
  const booked = {
    loanAccountNumber: bookAttempt.loanAccountNumber,
    processingFee: bookAttempt.processingFee,
    netAmount: bookAttempt.netAmount,
  };
  switch (answer.outcome) {
    case BookingAttemptOutcome.Succeeded:
      return {
        outcome: answer.outcome,
        ...booked,
        disbursementReference: answer.disbursement.reference,
        disbursedAmount: toDecimal(answer.disbursement.amount),
      };
    case BookingAttemptOutcome.Mismatch:
      return {
        outcome: answer.outcome,
        mismatchFields: answer.fields,
        ...booked,
        disbursementReference: answer.disbursement.reference,
        disbursedAmount: toDecimal(answer.disbursement.amount),
      };
    case BookingAttemptOutcome.Unavailable:
      return { outcome: answer.outcome, unavailableCause: answer.cause, ...booked };
    case BookingAttemptOutcome.Rejected:
      return { outcome: answer.outcome, rejectionCode: answer.code, ...booked };
  }
}
