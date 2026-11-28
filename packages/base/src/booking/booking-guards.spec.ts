import { RetryNotAvailableError, Role, SelfCheckNotAllowedError } from '@whitebank-lending-mvp/core';
import type { EntityManager } from 'typeorm';
import { RecordedRowNotFoundError } from '../application-lifecycle/recorded-row';
import type { TransitionGuardContext } from '../application-lifecycle/transitions';
import { OfferAcceptance } from '../offers/offer-acceptance.entity';
import { BookingAttempt } from './booking-attempt.entity';
import { BookingCheck } from './booking-check.entity';
import { Booking } from './booking.entity';
import { bookingCheckedGuard, bookingFailedGuard, bookingRetryGuard, bookingSubmissionGuard, payoutGuard } from './booking-guards';

const marco = { type: 'staff', userId: 'u-maker', role: Role.LoanOperations } as const;
const ella = { type: 'staff', userId: 'u-checker', role: Role.LoanOperationsSupervisor } as const;

interface Rows {
  booking?: object | null;
  acceptance?: object | null;
  check?: object | null;
  /** The attempt the move names. */
  attempt?: object | null;
  /** The newest book attempt before it. */
  previous?: object | null;
}

/** A manager that answers per entity from the rows it is given. */
function context(rows: Rows, actor: TransitionGuardContext['actor'], after: Record<string, string>): TransitionGuardContext {
  const findOneBy = jest.fn((entity: unknown) => {
    const found = entity === Booking ? rows.booking : entity === OfferAcceptance ? rows.acceptance : entity === BookingCheck ? rows.check : entity === BookingAttempt ? rows.attempt : null;
    return Promise.resolve(found ?? null);
  });
  const findOne = jest.fn(() => Promise.resolve(rows.previous ?? null));
  return {
    manager: { findOneBy, findOne } as unknown as EntityManager,
    application: { id: 'a-1' } as TransitionGuardContext['application'],
    actor,
    to: 'BOOKED',
    reason: 'reason',
    changes: { before: {}, after },
  };
}

const booking = { id: 'k-1', applicationId: 'a-1', offerId: 'o-1', makerId: 'u-maker' };
const check = { id: 'c-1', bookingId: 'k-1', applicationId: 'a-1', checkerId: 'u-checker' };

describe('bookingSubmissionGuard (OFFER_ACCEPTED to BOOKING_PENDING_CHECK)', () => {
  it('passes for the actor\'s own booking of the accepted offer', async () => {
    await expect(
      bookingSubmissionGuard(context({ booking, acceptance: { id: 'x-1' } }, marco, { bookingId: 'k-1' })),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['names no booking', { booking }, {}],
    ['finds no such booking', {}, { bookingId: 'k-1' }],
    ['finds a booking made by someone else', { booking: { ...booking, makerId: 'u-other' }, acceptance: { id: 'x-1' } }, { bookingId: 'k-1' }],
    ['finds no acceptance of the booked offer', { booking }, { bookingId: 'k-1' }],
  ])('fails with a plain error when the move %s', async (_name, rows, after) => {
    await expect(bookingSubmissionGuard(context(rows, marco, after))).rejects.toBeInstanceOf(RecordedRowNotFoundError);
  });

  it('refuses the system as the actor', async () => {
    await expect(bookingSubmissionGuard(context({ booking }, { type: 'system' }, { bookingId: 'k-1' }))).rejects.toThrow('Only a staff user');
  });
});

describe('bookingCheckedGuard (BOOKING_PENDING_CHECK to BOOKED)', () => {
  const after = { checkId: 'c-1', attemptId: 't-1' };
  const attempt = { id: 't-1', outcome: 'succeeded' };

  it('passes for the actor\'s own check by another user and a successful book attempt', async () => {
    await expect(bookingCheckedGuard(context({ check, booking, attempt }, ella, after))).resolves.toBeUndefined();
  });

  it('refuses a check by the booking\'s maker with SELF_CHECK_NOT_ALLOWED, whatever role they hold now', async () => {
    const own = { ...check, checkerId: 'u-maker' };

    await expect(bookingCheckedGuard(context({ check: own, booking, attempt }, { ...ella, userId: 'u-maker' }, after))).rejects.toBeInstanceOf(
      SelfCheckNotAllowedError,
    );
  });

  it('fails with a plain error for a check that is not the actor\'s own', async () => {
    await expect(bookingCheckedGuard(context({ check, booking, attempt }, { ...ella, userId: 'u-other' }, after))).rejects.toBeInstanceOf(RecordedRowNotFoundError);
  });

  it.each([['no attempt', null], ['a failed attempt', { id: 't-1', outcome: 'unavailable' }]])('fails with a plain error for %s', async (_name, found) => {
    await expect(bookingCheckedGuard(context({ check, booking, attempt: found }, ella, after))).rejects.toBeInstanceOf(RecordedRowNotFoundError);
  });
});

describe('bookingFailedGuard (BOOKING_PENDING_CHECK to BOOKING_FAILED)', () => {
  const after = { checkId: 'c-1', attemptId: 't-1' };

  it.each(['unavailable', 'rejected', 'mismatch'])('passes for the actor\'s own check and a %s book attempt', async (outcome) => {
    await expect(bookingFailedGuard(context({ check, booking, attempt: { id: 't-1', outcome } }, ella, after))).resolves.toBeUndefined();
  });

  it('refuses a succeeded attempt', async () => {
    await expect(bookingFailedGuard(context({ check, booking, attempt: { id: 't-1', outcome: 'succeeded' } }, ella, after))).rejects.toBeInstanceOf(
      RecordedRowNotFoundError,
    );
  });

  it('refuses a check by the booking\'s maker with SELF_CHECK_NOT_ALLOWED', async () => {
    const own = { ...check, checkerId: 'u-maker' };

    await expect(
      bookingFailedGuard(context({ check: own, booking, attempt: { id: 't-1', outcome: 'unavailable' } }, { ...ella, userId: 'u-maker' }, after)),
    ).rejects.toBeInstanceOf(SelfCheckNotAllowedError);
  });
});

describe('bookingRetryGuard (BOOKING_FAILED to BOOKED)', () => {
  const after = { bookingId: 'k-1', attemptId: 't-2' };
  const succeeded = { id: 't-2', outcome: 'succeeded', sequence: 2 };

  it('passes when the attempt before was unavailable and the check is by another user', async () => {
    await expect(bookingRetryGuard(context({ booking, check, attempt: succeeded, previous: { outcome: 'unavailable' } }, marco, after))).resolves.toBeUndefined();
  });

  it.each(['rejected', 'mismatch'] as const)('refuses with RETRY_NOT_AVAILABLE when the attempt before was %s', async (outcome) => {
    const attempt = bookingRetryGuard(context({ booking, check, attempt: succeeded, previous: { outcome } }, marco, after));

    await expect(attempt).rejects.toBeInstanceOf(RetryNotAvailableError);
    await expect(attempt).rejects.toThrow(`"${outcome}"`);
  });

  it('refuses when the stored check is by the booking\'s maker', async () => {
    await expect(
      bookingRetryGuard(context({ booking, check: { ...check, checkerId: 'u-maker' }, attempt: succeeded, previous: { outcome: 'unavailable' } }, marco, after)),
    ).rejects.toBeInstanceOf(SelfCheckNotAllowedError);
  });

  it.each([
    ['there is no check', { booking, attempt: succeeded, previous: { outcome: 'unavailable' } }],
    ['the attempt is not a success', { booking, check, attempt: { id: 't-2', outcome: 'unavailable', sequence: 2 }, previous: { outcome: 'unavailable' } }],
    ['no earlier book attempt exists', { booking, check, attempt: succeeded }],
  ])('fails with a plain error when %s', async (_name, rows) => {
    await expect(bookingRetryGuard(context(rows, marco, after))).rejects.toBeInstanceOf(RecordedRowNotFoundError);
  });
});

describe('payoutGuard (BOOKED to DISBURSED)', () => {
  const after = { bookingId: 'k-1', attemptId: 't-3' };

  it.each([marco, ella])('passes for the actor\'s own successful payout attempt (%#)', async (actor) => {
    await expect(payoutGuard(context({ booking, attempt: { id: 't-3', outcome: 'succeeded' } }, actor, after))).resolves.toBeUndefined();
  });

  it.each([['no attempt', null], ['a failed payout attempt', { id: 't-3', outcome: 'rejected' }]])('fails with a plain error for %s', async (_name, attempt) => {
    await expect(payoutGuard(context({ booking, attempt }, marco, after))).rejects.toBeInstanceOf(RecordedRowNotFoundError);
  });
});
