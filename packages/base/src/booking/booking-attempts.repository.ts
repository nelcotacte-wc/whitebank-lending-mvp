import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  BookingAttemptKind,
  BookingAttemptOutcome,
  BookingAttemptRequestKind,
  MoneyDecimal,
  ServiceUnavailableCause,
} from '@whitebank-lending-mvp/core';
import { type EntityManager, In, Repository } from 'typeorm';
import { BookingAttempt, type BookingAttemptStatus } from './booking-attempt.entity';

/** UNIQUE (booking_id, sequence): a violation can only come from a concurrent attempt (design D7). */
export const BOOKING_ATTEMPT_SEQUENCE_CONSTRAINT = 'booking_attempts_booking_id_sequence_key';
/** UNIQUE (tenant_id, request_key, kind): a violation means the request already made an attempt of that kind in this tenant. */
export const BOOKING_ATTEMPT_REQUEST_CONSTRAINT = 'booking_attempts_tenant_id_request_key_kind_key';
/** Partial UNIQUE: a violation means the booking already has a successful book attempt. */
export const BOOKING_ATTEMPT_ONE_BOOK_INDEX = 'booking_attempts_one_succeeded_book';
/** Partial UNIQUE: a violation means the booking already has a successful payout. */
export const BOOKING_ATTEMPT_ONE_PAYOUT_INDEX = 'booking_attempts_one_succeeded_disburse';

/**
 * What the caller records. Only the columns the outcome explains are set (database
 * CHECK). The id and timestamp are set here or by the database.
 */
export interface NewBookingAttempt {
  readonly tenantId: string;
  readonly bookingId: string;
  readonly applicationId: string;
  /** From `nextSequence`, computed in the same transaction after the application row is locked. */
  readonly sequence: number;
  readonly kind: BookingAttemptKind;
  readonly triggeredBy: string;
  readonly requestKind: BookingAttemptRequestKind;
  readonly requestKey: string;
  readonly requestFingerprint: string;
  readonly outcome: BookingAttemptOutcome;
  readonly unavailableCause?: ServiceUnavailableCause | null;
  readonly rejectionCode?: string | null;
  readonly mismatchFields?: readonly string[] | null;
  readonly loanAccountNumber?: string | null;
  readonly processingFee?: MoneyDecimal | null;
  readonly netAmount?: MoneyDecimal | null;
  readonly disbursementReference?: string | null;
  readonly disbursedAmount?: MoneyDecimal | null;
  readonly resultingStatus: BookingAttemptStatus;
  readonly resultingVersion: number;
}

/** Attempts are insert-only; there is no update or delete path. */
@Injectable()
export class BookingAttemptsRepository {
  constructor(@InjectRepository(BookingAttempt) private readonly attempts: Repository<BookingAttempt>) {}

  /**
   * Stores the attempt in the caller's transaction and returns it. The database
   * refuses a second successful book attempt or payout for the booking, a payout
   * before a successful book attempt, a reused sequence or request key, and an
   * attempt whose columns do not fit its outcome.
   */
  async record(manager: EntityManager, attempt: NewBookingAttempt): Promise<BookingAttempt> {
    const id = randomUUID();
    await manager.insert(BookingAttempt, {
      ...attempt,
      unavailableCause: attempt.unavailableCause ?? null,
      rejectionCode: attempt.rejectionCode ?? null,
      mismatchFields: attempt.mismatchFields ? [...attempt.mismatchFields] : null,
      loanAccountNumber: attempt.loanAccountNumber ?? null,
      processingFee: attempt.processingFee ?? null,
      netAmount: attempt.netAmount ?? null,
      disbursementReference: attempt.disbursementReference ?? null,
      disbursedAmount: attempt.disbursedAmount ?? null,
      id,
    });
    return manager.findOneByOrFail(BookingAttempt, { id });
  }

  /**
   * The next sequence for the booking: one more than the highest. Call it in the
   * attempt's own transaction, after the application row is locked (design D7), so
   * two attempts for one case never collide.
   */
  async nextSequence(manager: EntityManager, bookingId: string): Promise<number> {
    const latest = await manager.getRepository(BookingAttempt).findOne({ where: { bookingId }, order: { sequence: 'DESC' }, select: { sequence: true } });
    return (latest?.sequence ?? 0) + 1;
  }

  /** Oldest first. */
  listForBooking(bookingId: string, manager?: EntityManager): Promise<BookingAttempt[]> {
    return this.repository(manager).find({ where: { bookingId }, order: { sequence: 'ASC' } });
  }

  /** The attempts of several applications of one tenant, oldest first within each application (the booking exceptions list). */
  listForApplications(tenantId: string, applicationIds: readonly string[]): Promise<BookingAttempt[]> {
    if (applicationIds.length === 0) {
      return Promise.resolve([]);
    }
    return this.attempts.find({ where: { tenantId, applicationId: In([...applicationIds]) }, order: { applicationId: 'ASC', sequence: 'ASC' } });
  }

  /** The booking's newest attempt of a kind, if any. */
  findLatest(bookingId: string, kind: BookingAttemptKind, manager?: EntityManager): Promise<BookingAttempt | null> {
    return this.repository(manager).findOne({ where: { bookingId, kind }, order: { sequence: 'DESC' } });
  }

  /** The attempts a client key made in the tenant (at most one per kind), oldest first (idempotent replay). */
  listForRequestKey(tenantId: string, requestKey: string, manager?: EntityManager): Promise<BookingAttempt[]> {
    return this.repository(manager).find({ where: { tenantId, requestKey }, order: { sequence: 'ASC' } });
  }

  private repository(manager: EntityManager | undefined): Repository<BookingAttempt> {
    return manager ? manager.getRepository(BookingAttempt) : this.attempts;
  }
}
