import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ApplicationStatus } from '@whitebank-lending-mvp/core';
import { type EntityManager, Repository } from 'typeorm';
import type { BookingRequestOutcomeKind, BookingRequestPayoutOutcome } from './booking-request-outcome.entity';
import { BookingRequestOutcome } from './booking-request-outcome.entity';

/** UNIQUE (tenant_id, request_key): a violation means the request already stored its outcome in this tenant. */
export const BOOKING_REQUEST_OUTCOME_KEY_CONSTRAINT = 'booking_request_outcomes_tenant_id_request_key_key';

/** What the request records. The id and timestamp are set here or by the database. */
export interface NewBookingRequestOutcome {
  readonly tenantId: string;
  readonly requestKey: string;
  readonly requestKind: BookingRequestOutcomeKind;
  readonly bookingId: string;
  readonly applicationId: string;
  readonly payoutOutcome: BookingRequestPayoutOutcome;
  readonly resultingVersion: number;
}

/** Request outcomes are insert-only; there is no update or delete path. */
@Injectable()
export class BookingRequestOutcomesRepository {
  constructor(@InjectRepository(BookingRequestOutcome) private readonly outcomes: Repository<BookingRequestOutcome>) {}

  /** Stores the outcome in the caller's transaction and returns it. The resulting status is always BOOKED. */
  async record(manager: EntityManager, outcome: NewBookingRequestOutcome): Promise<BookingRequestOutcome> {
    const id = randomUUID();
    await manager.insert(BookingRequestOutcome, { ...outcome, resultingStatus: ApplicationStatus.Booked, id });
    return manager.findOneByOrFail(BookingRequestOutcome, { id });
  }

  /** The outcome a request's client key stored in the tenant, if any (idempotent replay). */
  findByRequestKey(tenantId: string, requestKey: string, manager?: EntityManager): Promise<BookingRequestOutcome | null> {
    return this.repository(manager).findOneBy({ tenantId, requestKey });
  }

  private repository(manager: EntityManager | undefined): Repository<BookingRequestOutcome> {
    return manager ? manager.getRepository(BookingRequestOutcome) : this.outcomes;
  }
}
