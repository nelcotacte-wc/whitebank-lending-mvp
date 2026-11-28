import type { BookingActionResult, Principal } from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { requestResult } from './booking-action-result';
import type { BookingAttempt } from './booking-attempt.entity';
import type { BookingRequestOutcomeKind } from './booking-request-outcome.entity';
import type { BookingRequestOutcomesRepository } from './booking-request-outcomes.repository';
import type { Booking } from './booking.entity';
import { recordCompletedByAnother } from './completed-by-another';
import type { PayoutStep } from './payout-step';

/** What the services that run the payout after a booking hand it. */
export interface PayAfterBookingRequest {
  /** The user whose request this is: the actor of the move to DISBURSED. */
  readonly principal: Principal;
  readonly booking: Booking;
  /** The booking's successful book attempt, which this request has just stored. */
  readonly bookAttempt: BookingAttempt;
  /** The check or the booking retry; the same value names the attempt's request kind and the outcome row's. */
  readonly requestKind: BookingRequestOutcomeKind;
  readonly requestKey: string;
  readonly requestFingerprint: string;
  /** The case version this request's booking left. */
  readonly bookedVersion: number;
}

/** What the payout-then-outcome step needs from the service that calls it. */
export interface PayAfterBookingDeps {
  readonly dataSource: DataSource;
  readonly outcomes: BookingRequestOutcomesRepository;
  readonly payout: PayoutStep;
}

/**
 * The payout that follows a BOOKED check or booking retry (design D7), as the requesting user. If another
 * request disbursed the case meanwhile, this request stores no payout attempt: it stores its own outcome row, so
 * its result, and a replay of it, say BOOKED at the version its booking left and that the payout was completed
 * elsewhere.
 */
export async function payAfterBooking(deps: PayAfterBookingDeps, request: PayAfterBookingRequest): Promise<BookingActionResult> {
  const { principal, booking, bookAttempt, bookedVersion } = request;
  const payout = await deps.payout.run({
    principal,
    booking,
    bookAttempt,
    requestKind: request.requestKind,
    requestKey: request.requestKey,
    requestFingerprint: request.requestFingerprint,
    startVersion: bookedVersion,
  });
  if (payout.kind === 'recorded') {
    return requestResult(principal, booking.applicationId, [bookAttempt, payout.attempt], null);
  }
  const outcome = await recordCompletedByAnother(deps.dataSource, deps.outcomes, principal, booking, {
    key: request.requestKey,
    kind: request.requestKind,
    bookedVersion,
  });
  return requestResult(principal, booking.applicationId, [bookAttempt], outcome);
}
