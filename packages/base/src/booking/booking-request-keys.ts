import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { BookingAttempt } from './booking-attempt.entity';
import { BookingCheck } from './booking-check.entity';
import { Booking } from './booking.entity';

/** A client key found under the submit action: the booking it created. */
export interface SubmitKeyUse {
  readonly action: 'submit';
  readonly booking: Booking;
}

/** A client key found under the check action: the check it created. */
export interface CheckKeyUse {
  readonly action: 'check';
  readonly check: BookingCheck;
}

/** A client key found on attempts: a booking retry's or a payout retry's, oldest first. */
export interface RetryKeyUse {
  readonly action: 'retry';
  readonly attempts: readonly BookingAttempt[];
}

/** Where a client key was already used, if anywhere. */
export type BookingKeyUse = SubmitKeyUse | CheckKeyUse | RetryKeyUse;

/**
 * Looks a client Idempotency-Key up across all three places the booking actions store it (design D8):
 * `bookings.idempotency_key` (submit), `booking_checks.idempotency_key` (check) and
 * `booking_attempts.request_key` (retries). Database uniqueness is per table, so this is what stops one
 * key being used for two different actions. Every action calls it first, whatever its own table is.
 */
@Injectable()
export class BookingRequestKeys {
  constructor(
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(BookingCheck) private readonly checks: Repository<BookingCheck>,
    @InjectRepository(BookingAttempt) private readonly attempts: Repository<BookingAttempt>,
  ) {}

  /** The first place the key was used, or null when it is new. */
  async find(tenantId: string, key: string, manager?: EntityManager): Promise<BookingKeyUse | null> {
    const bookings = manager ? manager.getRepository(Booking) : this.bookings;
    const booking = await bookings.findOneBy({ tenantId, idempotencyKey: key });
    if (booking) {
      return { action: 'submit', booking };
    }
    const checks = manager ? manager.getRepository(BookingCheck) : this.checks;
    const check = await checks.findOneBy({ tenantId, idempotencyKey: key });
    if (check) {
      return { action: 'check', check };
    }
    const attempts = manager ? manager.getRepository(BookingAttempt) : this.attempts;
    const retried = await attempts.find({ where: { tenantId, requestKey: key }, order: { sequence: 'ASC' } });
    return retried.length > 0 ? { action: 'retry', attempts: retried } : null;
  }

  /**
   * Takes the key's transaction-scoped advisory lock. Two requests with one key for different actions
   * then queue here, and the second one's lookup (made after this, in the same transaction) sees what
   * the first stored. The lock is released when the transaction ends.
   */
  async lock(manager: EntityManager, key: string): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
  }
}
