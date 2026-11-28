import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  ApplicationStatus,
  BookingAttemptKind,
  BookingAttemptOutcome,
  BookingAttemptRequestKind,
  type BookingActionRequest,
  type BookingActionResult,
  ConcurrentUpdateError,
  InvalidStatusTransitionError,
  NotFoundError,
  type Principal,
  RetryNotAvailableError,
  Role,
  RoleNotAllowedError,
  SelfCheckNotAllowedError,
} from '@whitebank-lending-mvp/core';
import { DataSource, type EntityManager } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { caseOutsideViewDetail, isInCaseView } from '../applications/case-views';
import { isUniqueViolationOn } from '../idempotency';
import { OffersRepository } from '../offers/offers.repository';
import { lockApplication } from './application-lock';
import { BookingActionName, bookingActionFingerprint } from './booking-action-fingerprint';
import type { BookingAttempt } from './booking-attempt.entity';
import {
  BOOKING_ATTEMPT_ONE_BOOK_INDEX,
  BOOKING_ATTEMPT_REQUEST_CONSTRAINT,
  BOOKING_ATTEMPT_SEQUENCE_CONSTRAINT,
  BookingAttemptsRepository,
} from './booking-attempts.repository';
import { BookingChecksRepository } from './booking-checks.repository';
import { BookingRequestOutcomeKind } from './booking-request-outcome.entity';
import { BookingRequestOutcomesRepository } from './booking-request-outcomes.repository';
import { bookingRetriedReason } from './booking-reason';
import type { Booking } from './booking.entity';
import { BookingsRepository } from './bookings.repository';
import { recordCompletedByAnother } from './completed-by-another';
import { bookAttemptColumns, type CoreBookAnswer, CoreBookingCall, loanAccountRequestFor } from './core-booking-call';
import { PayoutStep } from './payout-step';
import { RetryKeyAlreadyUsedError, RetryReplay, type RetryResult } from './retry-replay';

/**
 * Loan operations retries a BOOKING_FAILED booking whose latest book attempt was `unavailable` (AIM-7, design
 * D7), and the payout that follows a successful retry (AIM-8). The retry sends the core the booking's own key
 * B and the identical request, so the earlier check stands: no new check is stored. The pre-checks send
 * nothing to a service. The core is called outside any transaction. One short transaction then stores the
 * attempt and, when the account agrees, moves the case as the retrier, with the check's checker and the
 * booking's maker compared again. A failed retry stores its attempt only while the case is still at the
 * version it started from.
 */
@Injectable()
export class RetryBookingService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly applications: ApplicationsRepository,
    private readonly lifecycle: ApplicationLifecycle,
    private readonly bookings: BookingsRepository,
    private readonly checks: BookingChecksRepository,
    private readonly attempts: BookingAttemptsRepository,
    private readonly outcomes: BookingRequestOutcomesRepository,
    private readonly offers: OffersRepository,
    private readonly replay: RetryReplay,
    private readonly core: CoreBookingCall,
    private readonly payout: PayoutStep,
  ) {}

  /**
   * Check order (the first failure answers, and nothing is sent to a service before the last pre-check
   * passes): the key (replay or reuse, across all three key columns), the caller's role, the case in their
   * tenant and view, its version, its status, then the latest attempt's cause.
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, action, case or body.
   * @throws RoleNotAllowedError (403) when the caller is not loan operations or the case is outside their view.
   * @throws NotFoundError (404) for an unknown case or one in another tenant.
   * @throws ConcurrentUpdateError (409) when the case version is not `request.version`, or another request moved the case.
   * @throws InvalidStatusTransitionError (409) when the case is at the current version but not BOOKING_FAILED (DISBURSED included).
   * @throws RetryNotAvailableError (409) when the latest book attempt was `rejected` or `mismatch`.
   */
  async retry(principal: Principal, applicationId: string, request: BookingActionRequest, idempotencyKey: string): Promise<RetryResult> {
    const fingerprint = bookingActionFingerprint(BookingActionName.BookingRetry, applicationId, request);
    const existing = await this.replay.find(principal, idempotencyKey);
    if (existing) {
      return this.replay.answer(existing, principal, fingerprint);
    }

    const application = await this.loadRetryable(principal, applicationId, request);
    const booking = await this.bookings.findByApplicationId(application.id);
    const offer = await this.offers.findByApplicationId(application.id);
    if (!booking || !offer) {
      // A case is BOOKING_FAILED only with its booking and accepted offer stored.
      throw new Error('The case is BOOKING_FAILED but has no stored booking or offer');
    }
    await this.assertRetryHelps(booking);

    // No transaction and no lock is held while the core answers (design D7).
    const answer = await this.core.book(loanAccountRequestFor(principal.tenantId, application, booking, offer), offer);

    let bookAttempt: BookingAttempt;
    try {
      bookAttempt = await this.storeAttempt(principal, application, booking, request, idempotencyKey, fingerprint, answer);
    } catch (error) {
      if (error instanceof RetryKeyAlreadyUsedError) {
        return this.replay.answer(error.use, principal, fingerprint);
      }
      if (
        error instanceof ConcurrentUpdateError ||
        isUniqueViolationOn(error, [BOOKING_ATTEMPT_SEQUENCE_CONSTRAINT, BOOKING_ATTEMPT_REQUEST_CONSTRAINT, BOOKING_ATTEMPT_ONE_BOOK_INDEX])
      ) {
        return this.replay.resolveConflict(principal, idempotencyKey, fingerprint);
      }
      throw error;
    }

    if (answer.outcome !== BookingAttemptOutcome.Succeeded) {
      return { result: this.replay.resultOf(principal, application.id, [bookAttempt], null), replayed: false };
    }
    return { result: await this.payAfterBooking(principal, booking, bookAttempt, idempotencyKey, fingerprint, request.version + 1), replayed: false };
  }

  /**
   * The short transaction that stores the retry's book attempt, under the key's advisory lock and the
   * application row's lock. The case must still be BOOKING_FAILED at the version the retry started from, else
   * nothing is stored. A succeeded answer also moves the case to BOOKED as the retrier, with the check's
   * checker compared with the booking's maker again; a failed one makes no move.
   */
  private async storeAttempt(
    principal: Principal,
    application: Application,
    booking: Booking,
    request: BookingActionRequest,
    idempotencyKey: string,
    fingerprint: string,
    answer: CoreBookAnswer,
  ): Promise<BookingAttempt> {
    return this.dataSource.transaction(async (manager) => {
      await this.replay.claim(manager, principal, idempotencyKey);
      const locked = await lockApplication(manager, application.id, principal.tenantId);
      if (!locked || locked.status !== ApplicationStatus.BookingFailed || locked.version !== request.version) {
        throw new ConcurrentUpdateError();
      }
      const succeeded = answer.outcome === BookingAttemptOutcome.Succeeded;
      const checkId = succeeded ? await this.confirmCheckerIsNotMaker(manager, booking) : null;
      const status = succeeded ? ApplicationStatus.Booked : ApplicationStatus.BookingFailed;
      const version = succeeded ? request.version + 1 : request.version;
      const attempt = await this.attempts.record(manager, {
        tenantId: principal.tenantId,
        bookingId: booking.id,
        applicationId: application.id,
        sequence: await this.attempts.nextSequence(manager, booking.id),
        kind: BookingAttemptKind.Book,
        triggeredBy: principal.userId,
        requestKind: BookingAttemptRequestKind.BookingRetry,
        requestKey: idempotencyKey,
        requestFingerprint: fingerprint,
        ...bookAttemptColumns(answer),
        resultingStatus: status,
        resultingVersion: version,
      });
      if (answer.outcome === BookingAttemptOutcome.Succeeded) {
        const moved = await this.lifecycle.move(manager, {
          applicationId: application.id,
          tenantId: principal.tenantId,
          from: ApplicationStatus.BookingFailed,
          to: ApplicationStatus.Booked,
          actor: { type: 'staff', userId: principal.userId, role: principal.role },
          expectedVersion: request.version,
          reason: bookingRetriedReason(answer.account.accountNumber, answer.account.provider),
          // The history entry names the rows by id; the account number appears only in the reason.
          changes: {
            before: { status: ApplicationStatus.BookingFailed },
            after: { status: ApplicationStatus.Booked, bookingId: booking.id, checkId, attemptId: attempt.id },
          },
        });
        if (moved.version !== version) {
          throw new Error('The booking retry moved the case to an unexpected version');
        }
      }
      return attempt;
    });
  }

  /**
   * The check stored for the booking is by someone other than the booking's maker, read again in the transaction
   * that moves the case (the database trigger already makes it so). Returns the check's id.
   */
  private async confirmCheckerIsNotMaker(manager: EntityManager, booking: Booking): Promise<string> {
    const [check, storedBooking] = await Promise.all([this.checks.findByBookingId(booking.id, manager), this.bookings.findById(booking.id, manager)]);
    if (!check || !storedBooking) {
      // A booking is BOOKING_FAILED only after a check stored its first attempt.
      throw new Error('The booking being retried has no stored check');
    }
    if (check.checkerId === storedBooking.makerId) {
      throw new SelfCheckNotAllowedError();
    }
    return check.id;
  }

  /**
   * The payout that follows a successful retry (design D7), as the retrier. If another request disbursed the
   * case meanwhile, this request stores no payout attempt: it stores its own outcome row, so its result, and a
   * replay of it, say BOOKED at the version its booking left and that the payout was completed elsewhere.
   */
  private async payAfterBooking(
    principal: Principal,
    booking: Booking,
    bookAttempt: BookingAttempt,
    idempotencyKey: string,
    fingerprint: string,
    bookedVersion: number,
  ): Promise<BookingActionResult> {
    const payout = await this.payout.run({
      principal,
      booking,
      bookAttempt,
      requestKind: BookingAttemptRequestKind.BookingRetry,
      requestKey: idempotencyKey,
      requestFingerprint: fingerprint,
      startVersion: bookedVersion,
    });
    if (payout.kind === 'recorded') {
      return this.replay.resultOf(principal, booking.applicationId, [bookAttempt, payout.attempt], null);
    }
    const outcome = await recordCompletedByAnother(this.dataSource, this.outcomes, principal, booking, {
      key: idempotencyKey,
      kind: BookingRequestOutcomeKind.BookingRetry,
      bookedVersion,
    });
    return this.replay.resultOf(principal, booking.applicationId, [bookAttempt], outcome);
  }

  /** The latest book attempt must have been `unavailable`: a refused or differing booking is not fixed by calling again. */
  private async assertRetryHelps(booking: Booking): Promise<void> {
    const latest = await this.attempts.findLatest(booking.id, BookingAttemptKind.Book);
    if (!latest) {
      // A case is BOOKING_FAILED only with a book attempt stored.
      throw new Error('The case is BOOKING_FAILED but its booking has no book attempt');
    }
    if (latest.outcome === BookingAttemptOutcome.Rejected || latest.outcome === BookingAttemptOutcome.Mismatch) {
      throw new RetryNotAvailableError(latest.outcome);
    }
    if (latest.outcome !== BookingAttemptOutcome.Unavailable) {
      throw new Error('The case is BOOKING_FAILED but its latest book attempt succeeded');
    }
  }

  /** The case, only if the caller is loan operations and may see it, at the version the page was rendered from and BOOKING_FAILED. */
  private async loadRetryable(principal: Principal, applicationId: string, request: BookingActionRequest): Promise<Application> {
    if (principal.role !== Role.LoanOperations) {
      throw new RoleNotAllowedError(principal.role);
    }
    const application = await this.applications.findByIdInTenant(applicationId, principal.tenantId);
    if (!application) {
      throw new NotFoundError();
    }
    if (!isInCaseView(principal.role, application.status)) {
      throw new RoleNotAllowedError(principal.role, caseOutsideViewDetail(principal.role));
    }
    if (application.version !== request.version) {
      throw new ConcurrentUpdateError();
    }
    if (application.status !== ApplicationStatus.BookingFailed) {
      throw new InvalidStatusTransitionError(application.status, ApplicationStatus.Booked);
    }
    return application;
  }
}
