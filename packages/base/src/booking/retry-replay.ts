import { Injectable } from '@nestjs/common';
import {
  type BookingActionResult,
  ConcurrentUpdateError,
  IdempotencyKeyReusedError,
  type Principal,
} from '@whitebank-lending-mvp/core';
import type { EntityManager } from 'typeorm';
import { assertReplay } from '../idempotency';
import { bookingActionResult } from './booking-action-result';
import type { BookingAttempt } from './booking-attempt.entity';
import { BookingAttemptsRepository } from './booking-attempts.repository';
import { type BookingKeyUse, BookingRequestKeys } from './booking-request-keys';
import { BookingRequestOutcomesRepository } from './booking-request-outcomes.repository';
import type { BookingRequestOutcome } from './booking-request-outcome.entity';
import type { StaffDirectory } from './booking-view';

/** What a booking retry or a payout retry answers: its own result, and whether it is a replay (the controller sets the header). */
export interface RetryResult {
  readonly result: BookingActionResult;
  /** True when the Idempotency-Key had already made this retry: no service was called and nothing was stored. */
  readonly replayed: boolean;
}

/**
 * Thrown inside a retry's short transaction when the key's lookup, made again under its advisory lock, finds
 * the key already used. It rolls the transaction back, and the retry answers from that use instead.
 */
export class RetryKeyAlreadyUsedError extends Error {
  constructor(readonly use: BookingKeyUse) {
    super('The idempotency key was used by another request');
    this.name = 'RetryKeyAlreadyUsedError';
  }
}

/**
 * The idempotency handling the booking retry and the payout retry share (design D8). Both store their key on
 * `booking_attempts.request_key`, so a key is looked up across all three places the booking actions keep it,
 * looked up again under the key's advisory lock when the request stores its first record, and a replay is
 * rebuilt from the attempts (and outcome row) that request wrote.
 */
@Injectable()
export class RetryReplay {
  constructor(
    private readonly keys: BookingRequestKeys,
    private readonly attempts: BookingAttemptsRepository,
    private readonly outcomes: BookingRequestOutcomesRepository,
  ) {}

  /** Where the key was used before, if anywhere. */
  find(principal: Principal, key: string): Promise<BookingKeyUse | null> {
    return this.keys.find(principal.tenantId, key);
  }

  /**
   * Takes the key's advisory lock in the caller's transaction and looks the key up again, across all three
   * tables, so two concurrent requests with one key for different actions cannot both be stored.
   *
   * @throws RetryKeyAlreadyUsedError when the key was used since the pre-check.
   */
  async claim(manager: EntityManager, principal: Principal, key: string): Promise<void> {
    await this.keys.lock(manager, key);
    const used = await this.keys.find(principal.tenantId, key, manager);
    if (used) {
      throw new RetryKeyAlreadyUsedError(used);
    }
  }

  /**
   * A key used before: a retry by the same user whose fingerprint (action, case and body) matches is a replay,
   * rebuilt from what that request recorded. A key found under a submit or a check, or under the other retry
   * (its fingerprint names another action), is another action's, so it is refused.
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, action, case or body.
   */
  async answer(use: BookingKeyUse, principal: Principal, fingerprint: string): Promise<RetryResult> {
    const first = use.action === 'retry' ? use.attempts[0] : undefined;
    if (use.action !== 'retry' || first === undefined) {
      throw new IdempotencyKeyReusedError();
    }
    assertReplay({ userId: first.triggeredBy, fingerprint: first.requestFingerprint }, { userId: principal.userId, fingerprint });
    const outcome = await this.outcomes.findByRequestKey(first.requestKey);
    return { result: this.resultOf(principal, first.applicationId, use.attempts, outcome), replayed: true };
  }

  /**
   * A unique violation or a lost version means a concurrent request got there first. If it used this key,
   * this is a replay (or a reused key); otherwise another request won the case, and this one is a lost race.
   *
   * @throws ConcurrentUpdateError (409) when no request used this key.
   */
  async resolveConflict(principal: Principal, key: string, fingerprint: string): Promise<RetryResult> {
    const used = await this.keys.find(principal.tenantId, key);
    if (!used) {
      throw new ConcurrentUpdateError();
    }
    return this.answer(used, principal, fingerprint);
  }

  /** The caller is always the user whose attempts these are (a replay is refused for any other user). */
  resultOf(
    principal: Principal,
    applicationId: string,
    attempts: readonly BookingAttempt[],
    outcome: BookingRequestOutcome | null,
  ): BookingActionResult {
    const directory: StaffDirectory = new Map([[principal.userId, { displayName: principal.displayName, role: principal.role }]]);
    return bookingActionResult(applicationId, attempts, outcome, directory);
  }
}
