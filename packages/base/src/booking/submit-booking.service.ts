import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  ApplicationStatus,
  type BookingActionResult,
  ConcurrentUpdateError,
  IdempotencyKeyReusedError,
  InvalidStatusTransitionError,
  NotFoundError,
  type Principal,
  Role,
  RoleNotAllowedError,
  type SubmitBookingRequest,
} from '@whitebank-lending-mvp/core';
import { DataSource, type EntityManager } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { caseOutsideViewDetail, isInCaseView } from '../applications/case-views';
import { assertReplay, isUniqueViolationOn } from '../idempotency';
import { OfferAcceptancesRepository } from '../offers/offer-acceptances.repository';
import { OffersRepository } from '../offers/offers.repository';
import { bookingSubmittedReason } from './booking-reason';
import { type BookingKeyUse, BookingRequestKeys } from './booking-request-keys';
import { toBookingView } from './booking-view';
import type { Booking } from './booking.entity';
import {
  BOOKING_APPLICATION_CONSTRAINT,
  BOOKING_IDEMPOTENCY_CONSTRAINT,
  BOOKING_OFFER_CONSTRAINT,
  BookingsRepository,
} from './bookings.repository';
import { submitBookingFingerprint } from './submit-booking-fingerprint';

/** What a submit answers: the original result, and whether it is a replay (the controller sets the header). */
export interface SubmitBookingResult {
  readonly result: BookingActionResult;
  /** True when the Idempotency-Key had already created this booking: nothing was stored or changed. */
  readonly replayed: boolean;
}

/**
 * Loan operations submits the booking of an accepted offer (AIM-7, design D3, D8). Submitting calls no
 * simulated service. One transaction stores the booking with its server-made keys and moves the case to
 * BOOKING_PENDING_CHECK with its history entry. The version check, the booking's unique keys and the
 * key's advisory lock are what hold under concurrency.
 */
@Injectable()
export class SubmitBookingService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly applications: ApplicationsRepository,
    private readonly lifecycle: ApplicationLifecycle,
    private readonly bookings: BookingsRepository,
    private readonly keys: BookingRequestKeys,
    private readonly acceptances: OfferAcceptancesRepository,
    private readonly offers: OffersRepository,
  ) {}

  /**
   * Check order (the first failure answers): the key (replay or reuse, across all three key columns), the
   * case in the caller's tenant and view and the caller's role, its version, then its status. The body
   * (`version` and the 10 to 16 digit `destinationAccount`) is validated at the boundary before this is called.
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, action, case or body.
   * @throws NotFoundError (404) for an unknown case or one in another tenant.
   * @throws RoleNotAllowedError (403) when the caller is not loan operations or the case is outside their view.
   * @throws ConcurrentUpdateError (409) when the case version is not `request.version`, or another move won.
   * @throws InvalidStatusTransitionError (409) when the case is at the current version but not OFFER_ACCEPTED.
   */
  async submit(
    principal: Principal,
    applicationId: string,
    request: SubmitBookingRequest,
    idempotencyKey: string,
  ): Promise<SubmitBookingResult> {
    const fingerprint = submitBookingFingerprint(applicationId, request);
    const existing = await this.keys.find(principal.tenantId, idempotencyKey);
    if (existing) {
      return this.answerForExistingKey(existing, principal, fingerprint);
    }

    const application = await this.loadSubmittable(principal, applicationId, request);
    const acceptance = await this.acceptances.findByApplicationId(application.id);
    if (!acceptance) {
      // A case is OFFER_ACCEPTED only with an acceptance stored in the same transaction, so this is a defect.
      throw new Error('The case is OFFER_ACCEPTED but has no stored acceptance');
    }

    // Server keys: B for the core and D for the payout service, never taken from the request (ADR-003 R3).
    const bookingKey = randomUUID();
    const disbursementKey = randomUUID();
    const resultingVersion = request.version + 1;

    try {
      return await this.dataSource.transaction(async (manager) => {
        // Two requests with one key for different actions queue here, so the lookup below sees the first one's row.
        await this.keys.lock(manager, idempotencyKey);
        const stored = await this.keys.find(principal.tenantId, idempotencyKey, manager);
        if (stored) {
          return await this.answerForExistingKey(stored, principal, fingerprint, manager);
        }
        const booking = await this.bookings.record(manager, {
          tenantId: principal.tenantId,
          applicationId: application.id,
          offerId: acceptance.offerId,
          makerId: principal.userId,
          destinationAccount: request.destinationAccount,
          bookingKey,
          disbursementKey,
          idempotencyKey,
          requestFingerprint: fingerprint,
          resultingVersion,
        });
        const moved = await this.lifecycle.move(manager, {
          applicationId: application.id,
          tenantId: principal.tenantId,
          from: application.status,
          to: ApplicationStatus.BookingPendingCheck,
          actor: { type: 'staff', userId: principal.userId, role: principal.role },
          expectedVersion: request.version,
          reason: bookingSubmittedReason(booking.destinationAccount),
          // The history entry names the booking by id; the destination appears only as its last four digits, in the reason.
          changes: {
            before: { status: application.status },
            after: { status: ApplicationStatus.BookingPendingCheck, bookingId: booking.id, offerId: booking.offerId },
          },
        });
        if (moved.version !== resultingVersion) {
          throw new Error('The submit moved the case to an unexpected version');
        }
        return { result: await this.resultOf(booking, principal, manager), replayed: false };
      });
    } catch (error) {
      if (isUniqueViolationOn(error, [BOOKING_IDEMPOTENCY_CONSTRAINT, BOOKING_APPLICATION_CONSTRAINT, BOOKING_OFFER_CONSTRAINT])) {
        return this.resolveConflict(principal, idempotencyKey, fingerprint);
      }
      throw error;
    }
  }

  /**
   * A key used before: a submit by the same user with the same body is a replay, answered from the stored
   * booking, exactly as the original was. A key found under a check or a retry is another action's, so it is refused.
   */
  private async answerForExistingKey(
    existing: BookingKeyUse,
    principal: Principal,
    fingerprint: string,
    manager?: EntityManager,
  ): Promise<SubmitBookingResult> {
    if (existing.action !== 'submit') {
      throw new IdempotencyKeyReusedError();
    }
    const { booking } = existing;
    assertReplay(
      { userId: booking.makerId, fingerprint: booking.requestFingerprint },
      { userId: principal.userId, fingerprint },
    );
    return { result: await this.resultOf(booking, principal, manager), replayed: true };
  }

  /**
   * A unique violation means a concurrent writer got there first. If it used this key, this is a replay
   * (or a reused key); if the application or offer was booked under another key, another submit won the
   * case, so this one reads as a lost race.
   */
  private async resolveConflict(principal: Principal, idempotencyKey: string, fingerprint: string): Promise<SubmitBookingResult> {
    const byKey = await this.keys.find(principal.tenantId, idempotencyKey);
    if (!byKey) {
      throw new ConcurrentUpdateError();
    }
    return this.answerForExistingKey(byKey, principal, fingerprint);
  }

  /**
   * A submit's own result: the status and version its transaction left, and the booking as it was then
   * (no checker, no attempts). The maker is always the caller, because a replay is refused for any other user,
   * so `viewerIsMaker` is true. The net proceeds are the accepted offer's, as the case page shows them.
   */
  private async resultOf(booking: Booking, principal: Principal, manager?: EntityManager): Promise<BookingActionResult> {
    const offer = await this.offers.findById(booking.offerId, manager);
    if (!offer) {
      // The booking row names its offer by a foreign key, so a missing offer is a defect.
      throw new Error('The booking has no offer');
    }
    const directory = new Map([[principal.userId, { displayName: principal.displayName, role: principal.role }]]);
    return {
      applicationId: booking.applicationId,
      status: ApplicationStatus.BookingPendingCheck,
      version: booking.resultingVersion,
      outcome: toBookingView(booking, directory, null, [], offer, principal.userId),
    };
  }

  /** The case, only if the caller is loan operations and may see it, at the version the page was rendered from and OFFER_ACCEPTED (design D3: version first). */
  private async loadSubmittable(principal: Principal, applicationId: string, request: SubmitBookingRequest): Promise<Application> {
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
    if (application.status !== ApplicationStatus.OfferAccepted) {
      throw new InvalidStatusTransitionError(application.status, ApplicationStatus.BookingPendingCheck);
    }
    return application;
  }
}
