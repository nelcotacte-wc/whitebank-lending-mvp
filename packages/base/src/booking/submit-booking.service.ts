import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ApplicationStatus, type Principal, Role, type SubmitBookingRequest } from '@whitebank-lending-mvp/core';
import { DataSource } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { isUniqueViolationOn } from '../idempotency';
import { OfferAcceptancesRepository } from '../offers/offer-acceptances.repository';
import { bookingSubmittedReason } from './booking-reason';
import { type BookingActionAnswer, BookingReplay, type ReplayContext } from './booking-replay';
import {
  BOOKING_APPLICATION_CONSTRAINT,
  BOOKING_IDEMPOTENCY_CONSTRAINT,
  BOOKING_OFFER_CONSTRAINT,
  BookingsRepository,
} from './bookings.repository';
import { loadBookingCase } from './load-booking-case';
import { submitBookingFingerprint } from './submit-booking-fingerprint';

/** The submit being stored: the case, the accepted offer it books, and the request that made it. */
interface SubmitToStore {
  readonly principal: Principal;
  readonly application: Application;
  readonly offerId: string;
  readonly request: SubmitBookingRequest;
  readonly idempotencyKey: string;
  readonly fingerprint: string;
}

const isSubmitLostRace = (error: unknown): boolean =>
  isUniqueViolationOn(error, [BOOKING_IDEMPOTENCY_CONSTRAINT, BOOKING_APPLICATION_CONSTRAINT, BOOKING_OFFER_CONSTRAINT]);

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
    private readonly replay: BookingReplay,
    private readonly acceptances: OfferAcceptancesRepository,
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
  ): Promise<BookingActionAnswer> {
    const fingerprint = submitBookingFingerprint(applicationId, request);
    const context: ReplayContext = { principal, key: idempotencyKey, fingerprint, action: 'submit' };
    const existing = await this.replay.find(principal, idempotencyKey);
    if (existing) {
      return this.replay.answer(existing, context);
    }

    const application = await this.loadSubmittable(principal, applicationId, request);
    const acceptance = await this.acceptances.findByApplicationId(application.id);
    if (!acceptance) {
      // A case is OFFER_ACCEPTED only with an acceptance stored in the same transaction, so this is a defect.
      throw new Error('The case is OFFER_ACCEPTED but has no stored acceptance');
    }
    try {
      return await this.storeSubmit({ principal, application, offerId: acceptance.offerId, request, idempotencyKey, fingerprint });
    } catch (error) {
      return this.replay.recover(error, context, isSubmitLostRace);
    }
  }

  /** The one transaction: the key's lock, the booking with its server-made keys, and the move to BOOKING_PENDING_CHECK. */
  private async storeSubmit(input: SubmitToStore): Promise<BookingActionAnswer> {
    const { principal, application, offerId, request, idempotencyKey, fingerprint } = input;
    // Server keys: B for the core and D for the payout service, never taken from the request (ADR-003 R3).
    const bookingKey = randomUUID();
    const disbursementKey = randomUUID();
    const resultingVersion = request.version + 1;

    return this.dataSource.transaction(async (manager) => {
      // Two requests with one key for different actions queue here, so the lookup in the claim sees the first one's row.
      await this.replay.claim(manager, principal, idempotencyKey);
      const booking = await this.bookings.record(manager, {
        tenantId: principal.tenantId,
        applicationId: application.id,
        offerId,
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
      return { result: await this.replay.submitResult(booking, principal, manager), replayed: false };
    });
  }

  /** The case, only if the caller is loan operations and may see it, at the version the page was rendered from and OFFER_ACCEPTED (design D3: version first). */
  private loadSubmittable(principal: Principal, applicationId: string, request: SubmitBookingRequest): Promise<Application> {
    return loadBookingCase(
      this.applications,
      { principal, applicationId, version: request.version },
      { role: Role.LoanOperations, status: ApplicationStatus.OfferAccepted, to: ApplicationStatus.BookingPendingCheck },
    );
  }
}
