import { Injectable } from '@nestjs/common';
import {
  ApplicationStatus,
  type BookingActionResult,
  ConcurrentUpdateError,
  IdempotencyKeyReusedError,
  type Principal,
} from '@whitebank-lending-mvp/core';
import type { EntityManager } from 'typeorm';
import { assertReplay } from '../idempotency';
import { OffersRepository } from '../offers/offers.repository';
import { requestResult } from './booking-action-result';
import { BookingAttemptsRepository } from './booking-attempts.repository';
import { type BookingKeyUse, BookingRequestKeys, type CheckKeyUse, type RetryKeyUse } from './booking-request-keys';
import { BookingRequestOutcomesRepository } from './booking-request-outcomes.repository';
import { toBookingView } from './booking-view';
import type { Booking } from './booking.entity';

/** What a booking action answers: its own result, and whether it is a replay (the controller sets the header). */
export interface BookingActionAnswer {
  readonly result: BookingActionResult;
  /** True when the Idempotency-Key had already made this request: no service was called and nothing was stored. */
  readonly replayed: boolean;
}

/** The request being answered: who, with which key, and what it is (its body's fingerprint, and the action the key may be replayed for). */
export interface ReplayContext {
  readonly principal: Principal;
  readonly key: string;
  readonly fingerprint: string;
  /** `retry` covers the booking retry and the payout retry: their fingerprints name which. */
  readonly action: BookingKeyUse['action'];
}

/**
 * Thrown inside an action's short transaction when the key's lookup, made again under its advisory lock,
 * finds the key already used. It rolls the transaction back, and the action answers from that use instead.
 */
export class BookingKeyAlreadyUsedError extends Error {
  constructor(readonly use: BookingKeyUse) {
    super('The idempotency key was used by another request');
    this.name = 'BookingKeyAlreadyUsedError';
  }
}

/**
 * The idempotency handling the four booking actions share (design D8): submit, check, booking retry and payout
 * retry. A key is looked up across all three places the actions keep it, looked up again under the key's
 * advisory lock when the request stores its first record, and a replay is rebuilt from the records the original
 * request wrote, so it answers exactly as the original did.
 */
@Injectable()
export class BookingReplay {
  constructor(
    private readonly keys: BookingRequestKeys,
    private readonly attempts: BookingAttemptsRepository,
    private readonly outcomes: BookingRequestOutcomesRepository,
    private readonly offers: OffersRepository,
  ) {}

  /** Where the key was used before, if anywhere. */
  find(principal: Principal, key: string): Promise<BookingKeyUse | null> {
    return this.keys.find(principal.tenantId, key);
  }

  /**
   * Takes the key's advisory lock in the caller's transaction and looks the key up again, across all three
   * tables, so two concurrent requests with one key for different actions cannot both be stored.
   *
   * @throws BookingKeyAlreadyUsedError when the key was used since the pre-check.
   */
  async claim(manager: EntityManager, principal: Principal, key: string): Promise<void> {
    await this.keys.lock(manager, key);
    const used = await this.keys.find(principal.tenantId, key, manager);
    if (used) {
      throw new BookingKeyAlreadyUsedError(used);
    }
  }

  /**
   * A key used before: the same action by the same user whose fingerprint (action, case and body) matches is a
   * replay, rebuilt from what that request recorded. A key found under another action, or under the other
   * retry (its fingerprint names another action), is refused.
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, action, case or body.
   */
  async answer(use: BookingKeyUse, context: ReplayContext): Promise<BookingActionAnswer> {
    if (use.action !== context.action) {
      throw new IdempotencyKeyReusedError();
    }
    switch (use.action) {
      case 'submit':
        return this.answerSubmit(use.booking, context);
      case 'check':
        return this.answerCheck(use.check, context);
      case 'retry':
        return this.answerRetry(use.attempts, context);
    }
  }

  /**
   * The failure of an action's own transaction. A key found under its lock is a replay (or a reused key). A
   * unique violation or a lost version (`isLostRace`) means a concurrent request got there first: if it used this
   * key this is a replay, otherwise another request won the case. Anything else is rethrown.
   *
   * @throws ConcurrentUpdateError (409) when a request was lost to another and none used this key.
   */
  async recover(error: unknown, context: ReplayContext, isLostRace: (error: unknown) => boolean): Promise<BookingActionAnswer> {
    if (error instanceof BookingKeyAlreadyUsedError) {
      return this.answer(error.use, context);
    }
    if (isLostRace(error)) {
      return this.resolveConflict(context);
    }
    throw error;
  }

  /**
   * A submit's own result: the status and version its transaction left, and the booking as it was then (no
   * checker, no attempts). The maker is always the caller, because a replay is refused for any other user, so
   * `viewerIsMaker` is true. The net proceeds are the accepted offer's, as the case page shows them.
   */
  async submitResult(booking: Booking, principal: Principal, manager?: EntityManager): Promise<BookingActionResult> {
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

  private async resolveConflict(context: ReplayContext): Promise<BookingActionAnswer> {
    const used = await this.keys.find(context.principal.tenantId, context.key);
    if (!used) {
      throw new ConcurrentUpdateError();
    }
    return this.answer(used, context);
  }

  private async answerSubmit(booking: Booking, { principal, fingerprint }: ReplayContext): Promise<BookingActionAnswer> {
    assertReplay({ userId: booking.makerId, fingerprint: booking.requestFingerprint }, { userId: principal.userId, fingerprint });
    return { result: await this.submitResult(booking, principal), replayed: true };
  }

  private async answerCheck(check: CheckKeyUse['check'], { principal, fingerprint }: ReplayContext): Promise<BookingActionAnswer> {
    assertReplay({ userId: check.checkerId, fingerprint: check.requestFingerprint }, { userId: principal.userId, fingerprint });
    const [attempts, outcome] = await Promise.all([
      this.attempts.listForRequestKey(principal.tenantId, check.idempotencyKey),
      this.outcomes.findByRequestKey(principal.tenantId, check.idempotencyKey),
    ]);
    return { result: requestResult(principal, check.applicationId, attempts, outcome), replayed: true };
  }

  private async answerRetry(attempts: RetryKeyUse['attempts'], { principal, fingerprint }: ReplayContext): Promise<BookingActionAnswer> {
    const first = attempts[0];
    if (first === undefined) {
      throw new IdempotencyKeyReusedError();
    }
    assertReplay({ userId: first.triggeredBy, fingerprint: first.requestFingerprint }, { userId: principal.userId, fingerprint });
    const outcome = await this.outcomes.findByRequestKey(principal.tenantId, first.requestKey);
    return { result: requestResult(principal, first.applicationId, attempts, outcome), replayed: true };
  }
}
