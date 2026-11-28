import type { Principal } from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { isUniqueViolationOn } from '../idempotency';
import {
  type BookingRequestOutcome,
  type BookingRequestOutcomeKind,
  BookingRequestPayoutOutcome,
} from './booking-request-outcome.entity';
import { BOOKING_REQUEST_OUTCOME_KEY_CONSTRAINT, type BookingRequestOutcomesRepository } from './booking-request-outcomes.repository';
import type { Booking } from './booking.entity';

/**
 * A short transaction that stores the request's outcome row when its payout found the case already disbursed
 * by another request (design D7), so the request's result, and a replay of it, say BOOKED at the version its
 * booking left and that the payout was completed elsewhere. A row already stored under the key (the same
 * request written twice at once) is returned instead.
 */
export async function recordCompletedByAnother(
  dataSource: DataSource,
  outcomes: BookingRequestOutcomesRepository,
  principal: Principal,
  booking: Booking,
  request: { readonly key: string; readonly kind: BookingRequestOutcomeKind; readonly bookedVersion: number },
): Promise<BookingRequestOutcome> {
  try {
    return await dataSource.transaction((manager) =>
      outcomes.record(manager, {
        tenantId: principal.tenantId,
        requestKey: request.key,
        requestKind: request.kind,
        bookingId: booking.id,
        applicationId: booking.applicationId,
        payoutOutcome: BookingRequestPayoutOutcome.CompletedByAnotherRequest,
        resultingVersion: request.bookedVersion,
      }),
    );
  } catch (error) {
    if (isUniqueViolationOn(error, [BOOKING_REQUEST_OUTCOME_KEY_CONSTRAINT])) {
      const stored = await outcomes.findByRequestKey(principal.tenantId, request.key);
      if (stored) {
        return stored;
      }
    }
    throw error;
  }
}
