import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  ApplicationStatus,
  BookingAttemptKind,
  BookingAttemptOutcome,
  BookingAttemptRequestKind,
  type BookingActionRequest,
  ConcurrentUpdateError,
  type Principal,
  RetryNotAvailableError,
  Role,
} from '@whitebank-lending-mvp/core';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { isUniqueViolationOn } from '../idempotency';
import { BookingActionName, bookingActionFingerprint } from './booking-action-fingerprint';
import { requestResult } from './booking-action-result';
import {
  BOOKING_ATTEMPT_ONE_PAYOUT_INDEX,
  BOOKING_ATTEMPT_REQUEST_CONSTRAINT,
  BOOKING_ATTEMPT_SEQUENCE_CONSTRAINT,
  BookingAttemptsRepository,
} from './booking-attempts.repository';
import { type BookingActionAnswer, BookingReplay, type ReplayContext } from './booking-replay';
import { BookingsRepository } from './bookings.repository';
import { loadBookingCase } from './load-booking-case';
import { PayoutStep } from './payout-step';

const isPayoutRetryLostRace = (error: unknown): boolean =>
  error instanceof ConcurrentUpdateError ||
  isUniqueViolationOn(error, [BOOKING_ATTEMPT_SEQUENCE_CONSTRAINT, BOOKING_ATTEMPT_REQUEST_CONSTRAINT, BOOKING_ATTEMPT_ONE_PAYOUT_INDEX]);

/**
 * Loan operations retries the payout of a BOOKED case whose latest payout attempt was `unavailable`, or that has
 * none because the request stopped after the booking committed (AIM-8, design D7). The retry sends the payout
 * service the booking's own key D, the stored net amount and the destination, so the service holds one
 * disbursement however many times it is asked. The pre-checks send nothing to a service. The payout step then
 * calls the service outside any transaction and stores its result in one short transaction under the
 * application row's lock: a success moves the case to DISBURSED as the retrier, a failure stores the attempt
 * only, and a case another request moved meanwhile is a lost race that stores nothing.
 */
@Injectable()
export class RetryPayoutService {
  constructor(
    private readonly applications: ApplicationsRepository,
    private readonly bookings: BookingsRepository,
    private readonly attempts: BookingAttemptsRepository,
    private readonly replay: BookingReplay,
    private readonly payout: PayoutStep,
  ) {}

  /**
   * Check order (the first failure answers, and nothing is sent to a service before the last pre-check
   * passes): the key (replay or reuse, across all three key columns), the caller's role, the case in their
   * tenant and view, its version, its status, then the latest payout attempt's cause.
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, action, case or body.
   * @throws RoleNotAllowedError (403) when the caller is not loan operations or the case is outside their view.
   * @throws NotFoundError (404) for an unknown case or one in another tenant.
   * @throws ConcurrentUpdateError (409) when the case version is not `request.version`, or another request moved the case meanwhile.
   * @throws InvalidStatusTransitionError (409) when the case is at the current version but not BOOKED (DISBURSED included).
   * @throws RetryNotAvailableError (409) when the latest payout attempt was `rejected` or `mismatch`.
   */
  async retry(principal: Principal, applicationId: string, request: BookingActionRequest, idempotencyKey: string): Promise<BookingActionAnswer> {
    const fingerprint = bookingActionFingerprint(BookingActionName.PayoutRetry, applicationId, request);
    const context: ReplayContext = { principal, key: idempotencyKey, fingerprint, action: 'retry' };
    const existing = await this.replay.find(principal, idempotencyKey);
    if (existing) {
      return this.replay.answer(existing, context);
    }

    const application = await this.loadRetryable(principal, applicationId, request);
    const booking = await this.bookings.findByApplicationId(application.id);
    const bookAttempt = booking ? await this.attempts.findLatest(booking.id, BookingAttemptKind.Book) : null;
    if (!booking || !bookAttempt || bookAttempt.outcome !== BookingAttemptOutcome.Succeeded) {
      // A case is BOOKED only with its booking and a successful book attempt stored.
      throw new Error('The case is BOOKED but has no stored booking or successful book attempt');
    }
    await this.assertRetryHelps(booking.id);

    try {
      const payout = await this.payout.run({
        principal,
        booking,
        bookAttempt,
        requestKind: BookingAttemptRequestKind.PayoutRetry,
        requestKey: idempotencyKey,
        requestFingerprint: fingerprint,
        startVersion: request.version,
        // This retry has stored nothing under its key yet: the lock and the second lookup go in its attempt's transaction.
        beforeRecord: (manager) => this.replay.claim(manager, principal, idempotencyKey),
        // A request that stored a refusal while this retry was calling the service leaves the case BOOKED at the
        // same version, so the payout step's version check cannot see it: ask again under the application lock.
        afterLock: (manager) => this.assertRetryHelps(booking.id, manager),
      });
      if (payout.kind === 'case_moved') {
        // Another request disbursed the case, or moved it, while this payout was in flight: nothing is stored (design D7).
        throw new ConcurrentUpdateError();
      }
      return { result: requestResult(principal, application.id, [payout.attempt], null), replayed: false };
    } catch (error) {
      return this.replay.recover(error, context, isPayoutRetryLostRace);
    }
  }

  /** The latest payout attempt, if there is one, must have been `unavailable`: a refused or differing payout is not fixed by calling again. */
  private async assertRetryHelps(bookingId: string, manager?: EntityManager): Promise<void> {
    const latest = await this.attempts.findLatest(bookingId, BookingAttemptKind.Disburse, manager);
    if (!latest || latest.outcome === BookingAttemptOutcome.Unavailable) {
      return;
    }
    if (latest.outcome === BookingAttemptOutcome.Rejected || latest.outcome === BookingAttemptOutcome.Mismatch) {
      throw new RetryNotAvailableError(latest.outcome);
    }
    throw new Error('The case is BOOKED but its latest payout attempt succeeded');
  }

  /** The case, only if the caller is loan operations and may see it, at the version the page was rendered from and BOOKED. */
  private loadRetryable(principal: Principal, applicationId: string, request: BookingActionRequest): Promise<Application> {
    return loadBookingCase(
      this.applications,
      { principal, applicationId, version: request.version },
      { role: Role.LoanOperations, status: ApplicationStatus.Booked, to: ApplicationStatus.Disbursed },
    );
  }
}
