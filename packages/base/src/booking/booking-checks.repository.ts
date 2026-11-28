import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { BookingCheck } from './booking-check.entity';

/** UNIQUE (booking_id): a violation means the booking was already checked. */
export const BOOKING_CHECK_BOOKING_CONSTRAINT = 'booking_checks_booking_id_key';
/** UNIQUE (tenant_id, idempotency_key): a violation means the client key was used before. */
export const BOOKING_CHECK_KEY_CONSTRAINT = 'booking_checks_tenant_id_idempotency_key_key';

/** What the checker records. The id and timestamp are set here or by the database. */
export interface NewBookingCheck {
  readonly tenantId: string;
  readonly bookingId: string;
  readonly applicationId: string;
  readonly checkerId: string;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
}

/** Checks are insert-only; there is no update or delete path. */
@Injectable()
export class BookingChecksRepository {
  constructor(@InjectRepository(BookingCheck) private readonly checks: Repository<BookingCheck>) {}

  /**
   * Stores the check in the caller's transaction and returns it. The database
   * refuses a second check of the booking, a reused key, and a check by the
   * booking's maker.
   */
  async record(manager: EntityManager, check: NewBookingCheck): Promise<BookingCheck> {
    const id = randomUUID();
    await manager.insert(BookingCheck, { ...check, id });
    return manager.findOneByOrFail(BookingCheck, { id });
  }

  findByBookingId(bookingId: string, manager?: EntityManager): Promise<BookingCheck | null> {
    return this.repository(manager).findOneBy({ bookingId });
  }

  /** The check a client key already created, if any (idempotent replay). */
  findByIdempotencyKey(tenantId: string, idempotencyKey: string, manager?: EntityManager): Promise<BookingCheck | null> {
    return this.repository(manager).findOneBy({ tenantId, idempotencyKey });
  }

  private repository(manager: EntityManager | undefined): Repository<BookingCheck> {
    return manager ? manager.getRepository(BookingCheck) : this.checks;
  }
}
