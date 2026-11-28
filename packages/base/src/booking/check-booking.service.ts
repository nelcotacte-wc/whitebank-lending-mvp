import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  ApplicationStatus,
  BookingAttemptKind,
  BookingAttemptOutcome,
  BookingAttemptRequestKind,
  type BookingActionRequest,
  ConcurrentUpdateError,
  type Principal,
  Role,
  SelfCheckNotAllowedError,
} from '@whitebank-lending-mvp/core';
import { DataSource, type EntityManager } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { isUniqueViolationOn } from '../idempotency';
import type { Offer } from '../offers/offer.entity';
import { OffersRepository } from '../offers/offers.repository';
import { BookingActionName, bookingActionFingerprint } from './booking-action-fingerprint';
import { requestResult } from './booking-action-result';
import type { BookingAttempt } from './booking-attempt.entity';
import { BookingAttemptsRepository } from './booking-attempts.repository';
import type { BookingCheck } from './booking-check.entity';
import { BOOKING_CHECK_BOOKING_CONSTRAINT, BOOKING_CHECK_KEY_CONSTRAINT, BookingChecksRepository } from './booking-checks.repository';
import { type BookingActionAnswer, BookingReplay, type ReplayContext } from './booking-replay';
import { BookingRequestOutcomeKind } from './booking-request-outcome.entity';
import { BookingRequestOutcomesRepository } from './booking-request-outcomes.repository';
import type { Booking } from './booking.entity';
import { BookingsRepository } from './bookings.repository';
import { type BookAnswerToStore, bookAttemptColumns, checkReasonFor, CoreBookingCall, loanAccountRequestFor, statusAfterBook } from './core-booking-call';
import { loadBookingCase } from './load-booking-case';
import { payAfterBooking } from './pay-after-booking';
import { PayoutStep } from './payout-step';

/** The case a check acts on, with the booking and the accepted offer it is made of. */
interface CheckableCase {
  readonly application: Application;
  readonly booking: Booking;
  readonly offer: Offer;
}

/** The rows transaction 1 stores before it moves the case. */
interface StoredCheck {
  readonly check: BookingCheck;
  readonly attempt: BookingAttempt;
}

const isCheckLostRace = (error: unknown): boolean =>
  error instanceof ConcurrentUpdateError || isUniqueViolationOn(error, [BOOKING_CHECK_BOOKING_CONSTRAINT, BOOKING_CHECK_KEY_CONSTRAINT]);

/**
 * The supervisor's check of a booking (AIM-7, design D4, D8), and the payout that follows it in the same
 * request (AIM-8, design D7). The pre-checks run with no transaction and send nothing to a service. The core
 * is called outside any transaction. Transaction 1 stores the check and the book attempt and moves the case,
 * with the maker compared with the checker again; the payout step then makes its own short transaction.
 */
@Injectable()
export class CheckBookingService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly applications: ApplicationsRepository,
    private readonly lifecycle: ApplicationLifecycle,
    private readonly bookings: BookingsRepository,
    private readonly checks: BookingChecksRepository,
    private readonly attempts: BookingAttemptsRepository,
    private readonly outcomes: BookingRequestOutcomesRepository,
    private readonly offers: OffersRepository,
    private readonly replay: BookingReplay,
    private readonly core: CoreBookingCall,
    private readonly payout: PayoutStep,
  ) {}

  /**
   * Check order (the first failure answers, and nothing is sent to a service before the last pre-check
   * passes): the key (replay or reuse, across all three key columns), the caller's role, the case in their
   * tenant and view, its version, its status, then maker is not checker.
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, action, case or body.
   * @throws RoleNotAllowedError (403) when the caller is not a loan operations supervisor or the case is outside their view.
   * @throws NotFoundError (404) for an unknown case or one in another tenant.
   * @throws ConcurrentUpdateError (409) when the case version is not `request.version`, or another check won.
   * @throws InvalidStatusTransitionError (409) when the case is at the current version but not BOOKING_PENDING_CHECK.
   * @throws SelfCheckNotAllowedError (403) when the caller submitted the booking, whatever role they hold now.
   */
  async check(
    principal: Principal,
    applicationId: string,
    request: BookingActionRequest,
    idempotencyKey: string,
  ): Promise<BookingActionAnswer> {
    const fingerprint = bookingActionFingerprint(BookingActionName.Check, applicationId, request);
    const context: ReplayContext = { principal, key: idempotencyKey, fingerprint, action: 'check' };
    const existing = await this.replay.find(principal, idempotencyKey);
    if (existing) {
      return this.replay.answer(existing, context);
    }

    const { application, booking, offer } = await this.loadCheckable(principal, applicationId, request);
    // No transaction and no lock is held while the core answers (design D4 step 2).
    const answer = await this.core.book(loanAccountRequestFor(principal.tenantId, application, booking, offer), offer);

    let bookAttempt: BookingAttempt;
    try {
      bookAttempt = await this.storeCheck({ principal, application, booking, request, idempotencyKey, fingerprint, answer });
    } catch (error) {
      return this.replay.recover(error, context, isCheckLostRace);
    }

    if (answer.outcome !== BookingAttemptOutcome.Succeeded) {
      return { result: requestResult(principal, application.id, [bookAttempt], null), replayed: false };
    }
    const result = await payAfterBooking(
      { dataSource: this.dataSource, outcomes: this.outcomes, payout: this.payout },
      {
        principal,
        booking,
        bookAttempt,
        requestKind: BookingRequestOutcomeKind.Check,
        requestKey: idempotencyKey,
        requestFingerprint: fingerprint,
        bookedVersion: request.version + 1,
      },
    );
    return { result, replayed: false };
  }

  /**
   * Transaction 1 (design D4 step 5), under the key's advisory lock: stores the check and the book attempt and
   * moves the case to BOOKED or BOOKING_FAILED as the checker, with the maker compared with the checker again.
   */
  private async storeCheck(input: BookAnswerToStore): Promise<BookingAttempt> {
    const { principal, booking, idempotencyKey } = input;
    return this.dataSource.transaction(async (manager) => {
      // Two requests with one key for different actions queue here, so the lookup in the claim sees the first one's row.
      await this.replay.claim(manager, principal, idempotencyKey);
      await this.assertMakerIsNotChecker(manager, booking, principal);
      const stored = await this.recordCheck(manager, input);
      await this.moveCase(manager, input, stored);
      return stored.attempt;
    });
  }

  /** Maker is not checker, compared again on the stored booking in the transaction that moves the case. */
  private async assertMakerIsNotChecker(manager: EntityManager, booking: Booking, principal: Principal): Promise<void> {
    const storedBooking = await this.bookings.findById(booking.id, manager);
    if (!storedBooking) {
      // The booking was read a moment ago and bookings are never deleted, so a missing row is a defect, not a refusal.
      throw new Error('The booking to be checked is no longer stored');
    }
    if (storedBooking.makerId === principal.userId) {
      throw new SelfCheckNotAllowedError();
    }
  }

  private async recordCheck(manager: EntityManager, input: BookAnswerToStore): Promise<StoredCheck> {
    const { principal, application, booking, request, idempotencyKey, fingerprint, answer } = input;
    const check = await this.checks.record(manager, {
      tenantId: principal.tenantId,
      bookingId: booking.id,
      applicationId: application.id,
      checkerId: principal.userId,
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    // No application row lock before the sequence, unlike the later attempts (D7): a check is a booking's first attempt, and the
    // booking_checks UNIQUE (booking_id) insert above already makes a concurrent check wait for this transaction and lose.
    const attempt = await this.attempts.record(manager, {
      tenantId: principal.tenantId,
      bookingId: booking.id,
      applicationId: application.id,
      sequence: await this.attempts.nextSequence(manager, booking.id),
      kind: BookingAttemptKind.Book,
      triggeredBy: principal.userId,
      requestKind: BookingAttemptRequestKind.Check,
      requestKey: idempotencyKey,
      requestFingerprint: fingerprint,
      ...bookAttemptColumns(answer),
      resultingStatus: statusAfterBook(answer),
      resultingVersion: request.version + 1,
    });
    return { check, attempt };
  }

  private async moveCase(manager: EntityManager, input: BookAnswerToStore, stored: StoredCheck): Promise<void> {
    const { principal, application, booking, request, answer } = input;
    const to = statusAfterBook(answer);
    const moved = await this.lifecycle.move(manager, {
      applicationId: application.id,
      tenantId: principal.tenantId,
      from: ApplicationStatus.BookingPendingCheck,
      to,
      actor: { type: 'staff', userId: principal.userId, role: principal.role },
      expectedVersion: request.version,
      reason: checkReasonFor(answer),
      // The history entry names the rows by id; the account number appears only in the reason.
      changes: {
        before: { status: ApplicationStatus.BookingPendingCheck },
        after: { status: to, bookingId: booking.id, checkId: stored.check.id, attemptId: stored.attempt.id },
      },
    });
    if (moved.version !== stored.attempt.resultingVersion) {
      throw new Error('The check moved the case to an unexpected version');
    }
  }

  /**
   * The case, only if the caller is a supervisor who may see it, at the version the page was rendered from and
   * BOOKING_PENDING_CHECK, with its booking and offer, and only if the caller is not the booking's maker.
   */
  private async loadCheckable(principal: Principal, applicationId: string, request: BookingActionRequest): Promise<CheckableCase> {
    const application = await loadBookingCase(
      this.applications,
      { principal, applicationId, version: request.version },
      { role: Role.LoanOperationsSupervisor, status: ApplicationStatus.BookingPendingCheck, to: ApplicationStatus.Booked },
    );
    const booking = await this.bookings.findByApplicationId(application.id);
    const offer = await this.offers.findByApplicationId(application.id);
    if (!booking || !offer) {
      // A case is BOOKING_PENDING_CHECK only with its booking and accepted offer stored.
      throw new Error('The case is BOOKING_PENDING_CHECK but has no stored booking or offer');
    }
    if (booking.makerId === principal.userId) {
      throw new SelfCheckNotAllowedError();
    }
    return { application, booking, offer };
  }
}
