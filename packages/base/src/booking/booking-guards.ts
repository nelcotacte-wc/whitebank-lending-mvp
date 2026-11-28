import { BookingAttemptKind, BookingAttemptOutcome, RetryNotAvailableError, SelfCheckNotAllowedError } from '@whitebank-lending-mvp/core';
import { type EntityManager, LessThan } from 'typeorm';
import { RecordedRowNotFoundError, recordedRowId } from '../application-lifecycle/recorded-row';
import type { TransitionGuard, TransitionGuardContext } from '../application-lifecycle/transitions';
import { OfferAcceptance } from '../offers/offer-acceptance.entity';
import { BookingAttempt } from './booking-attempt.entity';
import { BookingCheck } from './booking-check.entity';
import { Booking } from './booking.entity';

// The guards of the five booking and payout rows (design D1). Each runs inside the move's
// transaction, after the service recorded the rows the move rests on, and looks them up by the ids
// the move names in `changes.after` (`bookingId`, `checkId`, `attemptId`), so it sees the actor's own rows and never another request's.
// A row the caller was meant to record and did not is a coding mistake (a plain Error), not
// something a user can cause. The refusals a user can cause (the maker checking their own booking,
// a retry that cannot help) are domain errors.

const BOOKING_NOT_RECORDED = "A case moves to BOOKING_PENDING_CHECK only with the actor's own booking recorded first";
const CHECK_NOT_RECORDED = "A booking moves to BOOKED or BOOKING_FAILED only with the actor's own check recorded first";
const BOOK_ATTEMPT_NOT_RECORDED = "A booking moves out of BOOKING_PENDING_CHECK or BOOKING_FAILED only with the actor's own book attempt recorded first";
const PAYOUT_NOT_RECORDED = "A case moves to DISBURSED only with the actor's own successful payout attempt recorded first";

function staffUserId(context: TransitionGuardContext): string {
  if (context.actor.type !== 'staff') {
    throw new Error('Only a staff user makes a booking or payout move');
  }
  return context.actor.userId;
}

/** The booking the move names, for this application. */
async function namedBooking(context: TransitionGuardContext, bookingIdKey = 'bookingId'): Promise<Booking> {
  const booking = await context.manager.findOneBy(Booking, {
    id: recordedRowId(context.changes, bookingIdKey, BOOKING_NOT_RECORDED),
    applicationId: context.application.id,
  });
  if (!booking) {
    throw new RecordedRowNotFoundError(BOOKING_NOT_RECORDED);
  }
  return booking;
}

/** The check the move names: the actor's own, for this application. */
async function namedCheck(context: TransitionGuardContext, actorId: string): Promise<BookingCheck> {
  const check = await context.manager.findOneBy(BookingCheck, {
    id: recordedRowId(context.changes, 'checkId', CHECK_NOT_RECORDED),
    applicationId: context.application.id,
  });
  if (!check || check.checkerId !== actorId) {
    throw new RecordedRowNotFoundError(CHECK_NOT_RECORDED);
  }
  return check;
}

/** Maker is not checker, re-read from the stored booking in this transaction, whatever role either holds now. */
async function assertCheckerIsNotMaker(manager: EntityManager, check: BookingCheck): Promise<Booking> {
  const booking = await manager.findOneBy(Booking, { id: check.bookingId, applicationId: check.applicationId });
  if (!booking) {
    throw new RecordedRowNotFoundError(CHECK_NOT_RECORDED);
  }
  if (booking.makerId === check.checkerId) {
    throw new SelfCheckNotAllowedError();
  }
  return booking;
}

/** The actor's own attempt the move names, for this booking and of this kind. */
async function namedAttempt(
  context: TransitionGuardContext,
  actorId: string,
  booking: Booking,
  kind: BookingAttemptKind,
  notRecorded: string,
): Promise<BookingAttempt> {
  const attempt = await context.manager.findOneBy(BookingAttempt, {
    id: recordedRowId(context.changes, 'attemptId', notRecorded),
    bookingId: booking.id,
    applicationId: context.application.id,
    kind,
    triggeredBy: actorId,
  });
  if (!attempt) {
    throw new RecordedRowNotFoundError(notRecorded);
  }
  return attempt;
}

/**
 * OFFER_ACCEPTED to BOOKING_PENDING_CHECK: the application's accepted offer is the one booked, and the
 * move names the actor's own booking. The database's composite and acceptance foreign keys say the same.
 */
export const bookingSubmissionGuard: TransitionGuard = async (context) => {
  const actorId = staffUserId(context);
  const booking = await namedBooking(context);
  const accepted = await context.manager.findOneBy(OfferAcceptance, {
    applicationId: context.application.id,
    offerId: booking.offerId,
  });
  if (booking.makerId !== actorId || !accepted) {
    throw new RecordedRowNotFoundError(BOOKING_NOT_RECORDED);
  }
};

/**
 * BOOKING_PENDING_CHECK to BOOKED: the actor's own check, by someone other than the booking's maker, and
 * the actor's own successful book attempt for this booking, all in this transaction.
 *
 * @throws SelfCheckNotAllowedError (403) when the checker is the booking's maker.
 */
export const bookingCheckedGuard: TransitionGuard = async (context) => {
  const actorId = staffUserId(context);
  const check = await namedCheck(context, actorId);
  const booking = await assertCheckerIsNotMaker(context.manager, check);
  const attempt = await namedAttempt(context, actorId, booking, BookingAttemptKind.Book, BOOK_ATTEMPT_NOT_RECORDED);
  if (attempt.outcome !== BookingAttemptOutcome.Succeeded) {
    throw new RecordedRowNotFoundError(BOOK_ATTEMPT_NOT_RECORDED);
  }
};

/**
 * BOOKING_PENDING_CHECK to BOOKING_FAILED: the actor's own check, by someone other than the maker, and
 * the actor's own failed book attempt for this booking, all in this transaction.
 *
 * @throws SelfCheckNotAllowedError (403) when the checker is the booking's maker.
 */
export const bookingFailedGuard: TransitionGuard = async (context) => {
  const actorId = staffUserId(context);
  const check = await namedCheck(context, actorId);
  const booking = await assertCheckerIsNotMaker(context.manager, check);
  const attempt = await namedAttempt(context, actorId, booking, BookingAttemptKind.Book, BOOK_ATTEMPT_NOT_RECORDED);
  if (attempt.outcome === BookingAttemptOutcome.Succeeded) {
    throw new RecordedRowNotFoundError(BOOK_ATTEMPT_NOT_RECORDED);
  }
};

/**
 * BOOKING_FAILED to BOOKED, the booking retry: the actor's own successful book attempt follows a book
 * attempt that was `unavailable`, and the booking's check, by someone other than the maker, is re-read here.
 *
 * @throws RetryNotAvailableError (409) when the attempt before this one was refused or did not match.
 * @throws SelfCheckNotAllowedError (403) when the stored check is by the booking's maker.
 */
export const bookingRetryGuard: TransitionGuard = async (context) => {
  const actorId = staffUserId(context);
  const booking = await namedBooking(context);
  const check = await context.manager.findOneBy(BookingCheck, { bookingId: booking.id });
  if (!check) {
    throw new RecordedRowNotFoundError(CHECK_NOT_RECORDED);
  }
  await assertCheckerIsNotMaker(context.manager, check);
  const attempt = await namedAttempt(context, actorId, booking, BookingAttemptKind.Book, BOOK_ATTEMPT_NOT_RECORDED);
  if (attempt.outcome !== BookingAttemptOutcome.Succeeded) {
    throw new RecordedRowNotFoundError(BOOK_ATTEMPT_NOT_RECORDED);
  }
  const previous = await context.manager.findOne(BookingAttempt, {
    where: { bookingId: booking.id, kind: BookingAttemptKind.Book, sequence: LessThan(attempt.sequence) },
    order: { sequence: 'DESC' },
  });
  if (!previous) {
    throw new RecordedRowNotFoundError(BOOK_ATTEMPT_NOT_RECORDED);
  }
  if (previous.outcome === BookingAttemptOutcome.Rejected || previous.outcome === BookingAttemptOutcome.Mismatch) {
    throw new RetryNotAvailableError(previous.outcome);
  }
  if (previous.outcome !== BookingAttemptOutcome.Unavailable) {
    throw new RecordedRowNotFoundError(BOOK_ATTEMPT_NOT_RECORDED);
  }
};

/** BOOKED to DISBURSED: the actor's own successful payout attempt for this case's booking, in this transaction. */
export const payoutGuard: TransitionGuard = async (context) => {
  const actorId = staffUserId(context);
  const booking = await namedBooking(context);
  const attempt = await namedAttempt(context, actorId, booking, BookingAttemptKind.Disburse, PAYOUT_NOT_RECORDED);
  if (attempt.outcome !== BookingAttemptOutcome.Succeeded) {
    throw new RecordedRowNotFoundError(PAYOUT_NOT_RECORDED);
  }
};
