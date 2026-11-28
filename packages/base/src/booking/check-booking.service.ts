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
  IdempotencyKeyReusedError,
  InvalidStatusTransitionError,
  NotFoundError,
  type Principal,
  Role,
  RoleNotAllowedError,
  SelfCheckNotAllowedError,
} from '@whitebank-lending-mvp/core';
import { DataSource } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { caseOutsideViewDetail, isInCaseView } from '../applications/case-views';
import { assertReplay, isUniqueViolationOn } from '../idempotency';
import { OffersRepository } from '../offers/offers.repository';
import { BookingActionName, bookingActionFingerprint } from './booking-action-fingerprint';
import { bookingActionResult } from './booking-action-result';
import type { BookingAttempt } from './booking-attempt.entity';
import { BookingAttemptsRepository } from './booking-attempts.repository';
import { BOOKING_CHECK_BOOKING_CONSTRAINT, BOOKING_CHECK_KEY_CONSTRAINT, BookingChecksRepository } from './booking-checks.repository';
import { type BookingKeyUse, BookingRequestKeys } from './booking-request-keys';
import {
  BOOKING_REQUEST_OUTCOME_KEY_CONSTRAINT,
  BookingRequestOutcomesRepository,
} from './booking-request-outcomes.repository';
import { BookingRequestOutcomeKind, BookingRequestPayoutOutcome, type BookingRequestOutcome } from './booking-request-outcome.entity';
import type { StaffDirectory } from './booking-view';
import type { Booking } from './booking.entity';
import { BookingsRepository } from './bookings.repository';
import { bookAttemptColumns, checkReasonFor, CoreBookingCall, loanAccountRequestFor } from './core-booking-call';
import { PayoutStep } from './payout-step';

/** What a check answers: its own result, and whether it is a replay (the controller sets the header). */
export interface CheckBookingResult {
  readonly result: BookingActionResult;
  /** True when the Idempotency-Key had already made this check: no service was called and nothing was stored. */
  readonly replayed: boolean;
}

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
    private readonly keys: BookingRequestKeys,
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
  ): Promise<CheckBookingResult> {
    const fingerprint = bookingActionFingerprint(BookingActionName.Check, applicationId, request);
    const existing = await this.keys.find(principal.tenantId, idempotencyKey);
    if (existing) {
      return this.answerForExistingKey(existing, principal, fingerprint);
    }

    const application = await this.loadCheckable(principal, applicationId, request);
    const booking = await this.bookings.findByApplicationId(application.id);
    const offer = await this.offers.findByApplicationId(application.id);
    if (!booking || !offer) {
      // A case is BOOKING_PENDING_CHECK only with its booking and accepted offer stored.
      throw new Error('The case is BOOKING_PENDING_CHECK but has no stored booking or offer');
    }
    if (booking.makerId === principal.userId) {
      throw new SelfCheckNotAllowedError();
    }

    // No transaction and no lock is held while the core answers (design D4 step 2).
    const answer = await this.core.book(loanAccountRequestFor(principal.tenantId, application, booking, offer), offer);
    const succeeded = answer.outcome === BookingAttemptOutcome.Succeeded;
    const resultingVersion = request.version + 1;

    let bookAttempt: BookingAttempt;
    try {
      const stored = await this.dataSource.transaction(async (manager) => {
        // Two requests with one key for different actions queue here, so the lookup below sees the first one's row.
        await this.keys.lock(manager, idempotencyKey);
        const found = await this.keys.find(principal.tenantId, idempotencyKey, manager);
        if (found) {
          return { kind: 'replay', use: found } as const;
        }
        // Maker is not checker, compared again on the stored booking in the transaction that moves the case.
        const storedBooking = await this.bookings.findById(booking.id, manager);
        if (!storedBooking || storedBooking.makerId === principal.userId) {
          throw new SelfCheckNotAllowedError();
        }
        const check = await this.checks.record(manager, {
          tenantId: principal.tenantId,
          bookingId: booking.id,
          applicationId: application.id,
          checkerId: principal.userId,
          idempotencyKey,
          requestFingerprint: fingerprint,
        });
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
          resultingStatus: succeeded ? ApplicationStatus.Booked : ApplicationStatus.BookingFailed,
          resultingVersion,
        });
        const to = succeeded ? ApplicationStatus.Booked : ApplicationStatus.BookingFailed;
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
            after: { status: to, bookingId: booking.id, checkId: check.id, attemptId: attempt.id },
          },
        });
        if (moved.version !== resultingVersion) {
          throw new Error('The check moved the case to an unexpected version');
        }
        return { kind: 'stored', attempt } as const;
      });
      if (stored.kind === 'replay') {
        return this.answerForExistingKey(stored.use, principal, fingerprint);
      }
      bookAttempt = stored.attempt;
    } catch (error) {
      if (isUniqueViolationOn(error, [BOOKING_CHECK_BOOKING_CONSTRAINT, BOOKING_CHECK_KEY_CONSTRAINT]) || error instanceof ConcurrentUpdateError) {
        return this.resolveConflict(principal, idempotencyKey, fingerprint);
      }
      throw error;
    }

    if (!succeeded) {
      return { result: this.resultOf(principal, application.id, [bookAttempt], null), replayed: false };
    }
    return { result: await this.payAfterBooking(principal, booking, bookAttempt, idempotencyKey, fingerprint, resultingVersion), replayed: false };
  }

  /**
   * The payout that follows a BOOKED check (design D7), as the requesting supervisor. If another request
   * disbursed the case meanwhile, this request stores no payout attempt: it stores its own outcome row, so its
   * result, and a replay of it, say BOOKED at the version its booking left and that the payout was completed elsewhere.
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
      requestKind: BookingAttemptRequestKind.Check,
      requestKey: idempotencyKey,
      requestFingerprint: fingerprint,
      startVersion: bookedVersion,
    });
    if (payout.kind === 'recorded') {
      return this.resultOf(principal, booking.applicationId, [bookAttempt, payout.attempt], null);
    }
    const outcome = await this.recordCompletedByAnother(principal, booking, idempotencyKey, bookedVersion);
    return this.resultOf(principal, booking.applicationId, [bookAttempt], outcome);
  }

  /** A short transaction that stores the request's outcome row; a row already stored under this key is returned instead. */
  private async recordCompletedByAnother(principal: Principal, booking: Booking, requestKey: string, bookedVersion: number): Promise<BookingRequestOutcome> {
    try {
      return await this.dataSource.transaction((manager) =>
        this.outcomes.record(manager, {
          tenantId: principal.tenantId,
          requestKey,
          requestKind: BookingRequestOutcomeKind.Check,
          bookingId: booking.id,
          applicationId: booking.applicationId,
          payoutOutcome: BookingRequestPayoutOutcome.CompletedByAnotherRequest,
          resultingVersion: bookedVersion,
        }),
      );
    } catch (error) {
      if (isUniqueViolationOn(error, [BOOKING_REQUEST_OUTCOME_KEY_CONSTRAINT])) {
        const stored = await this.outcomes.findByRequestKey(requestKey);
        if (stored) {
          return stored;
        }
      }
      throw error;
    }
  }

  /**
   * A key used before: a check by the same user with the same body is a replay, rebuilt from the records that
   * request wrote. A key found under a submit or a retry is another action's, so it is refused.
   */
  private async answerForExistingKey(existing: BookingKeyUse, principal: Principal, fingerprint: string): Promise<CheckBookingResult> {
    if (existing.action !== 'check') {
      throw new IdempotencyKeyReusedError();
    }
    const { check } = existing;
    assertReplay({ userId: check.checkerId, fingerprint: check.requestFingerprint }, { userId: principal.userId, fingerprint });
    const [attempts, outcome] = await Promise.all([
      this.attempts.listForRequestKey(check.idempotencyKey),
      this.outcomes.findByRequestKey(check.idempotencyKey),
    ]);
    return { result: this.resultOf(principal, check.applicationId, attempts, outcome), replayed: true };
  }

  /**
   * A unique violation or a lost version means a concurrent check got there first. If it used this key, this is a
   * replay (or a reused key); otherwise another check won the case, and this one reads as a lost race.
   */
  private async resolveConflict(principal: Principal, idempotencyKey: string, fingerprint: string): Promise<CheckBookingResult> {
    const byKey = await this.keys.find(principal.tenantId, idempotencyKey);
    if (!byKey) {
      throw new ConcurrentUpdateError();
    }
    return this.answerForExistingKey(byKey, principal, fingerprint);
  }

  /** The caller is always the checker whose attempts these are (a replay is refused for any other user). */
  private resultOf(
    principal: Principal,
    applicationId: string,
    attempts: readonly BookingAttempt[],
    outcome: BookingRequestOutcome | null,
  ): BookingActionResult {
    const directory: StaffDirectory = new Map([[principal.userId, { displayName: principal.displayName, role: principal.role }]]);
    return bookingActionResult(applicationId, attempts, outcome, directory);
  }

  /** The case, only if the caller is a supervisor who may see it, at the version the page was rendered from and BOOKING_PENDING_CHECK. */
  private async loadCheckable(principal: Principal, applicationId: string, request: BookingActionRequest): Promise<Application> {
    if (principal.role !== Role.LoanOperationsSupervisor) {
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
    if (application.status !== ApplicationStatus.BookingPendingCheck) {
      throw new InvalidStatusTransitionError(application.status, ApplicationStatus.Booked);
    }
    return application;
  }
}
