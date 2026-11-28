import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { Booking } from './booking.entity';

/** UNIQUE (application_id): a violation means the application already has a booking. */
export const BOOKING_APPLICATION_CONSTRAINT = 'bookings_application_id_key';
/** UNIQUE (offer_id): a violation means the offer is already booked. */
export const BOOKING_OFFER_CONSTRAINT = 'bookings_offer_id_key';
/** UNIQUE (booking_key): a violation means the core key B is already used. */
export const BOOKING_KEY_CONSTRAINT = 'bookings_booking_key_key';
/** UNIQUE (disbursement_key): a violation means the payout key D is already used. */
export const BOOKING_DISBURSEMENT_KEY_CONSTRAINT = 'bookings_disbursement_key_key';
/** UNIQUE (tenant_id, idempotency_key): a violation means the client key was used before. */
export const BOOKING_IDEMPOTENCY_CONSTRAINT = 'bookings_tenant_id_idempotency_key_key';

/** What the caller submits. The id and timestamp are set here or by the database. */
export interface NewBooking {
  readonly tenantId: string;
  readonly applicationId: string;
  readonly offerId: string;
  readonly makerId: string;
  readonly destinationAccount: string;
  /** Server key B for the core. */
  readonly bookingKey: string;
  /** Server key D for the payout service. */
  readonly disbursementKey: string;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
  /** The case version the submit's own transaction leaves. */
  readonly resultingVersion: number;
}

/** Bookings are insert-only; there is no update or delete path. */
@Injectable()
export class BookingsRepository {
  constructor(@InjectRepository(Booking) private readonly bookings: Repository<Booking>) {}

  /**
   * Stores the booking in the caller's transaction and returns it. The database
   * refuses a second booking for the application, a booking of another
   * application's offer or of an offer that was not accepted, a destination that
   * is not 10 to 16 digits, and a reused key.
   */
  async record(manager: EntityManager, booking: NewBooking): Promise<Booking> {
    const id = randomUUID();
    await manager.insert(Booking, { ...booking, id });
    return manager.findOneByOrFail(Booking, { id });
  }

  findByApplicationId(applicationId: string, manager?: EntityManager): Promise<Booking | null> {
    return this.repository(manager).findOneBy({ applicationId });
  }

  findById(id: string, manager?: EntityManager): Promise<Booking | null> {
    return this.repository(manager).findOneBy({ id });
  }

  /** The booking a client key already created, if any (idempotent replay). */
  findByIdempotencyKey(tenantId: string, idempotencyKey: string, manager?: EntityManager): Promise<Booking | null> {
    return this.repository(manager).findOneBy({ tenantId, idempotencyKey });
  }

  private repository(manager: EntityManager | undefined): Repository<Booking> {
    return manager ? manager.getRepository(Booking) : this.bookings;
  }
}
