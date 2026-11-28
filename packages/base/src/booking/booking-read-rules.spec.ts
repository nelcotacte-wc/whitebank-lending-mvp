import { ApplicationStatus, Role } from '@whitebank-lending-mvp/core';
import { type AttemptSummary, canRetryBooking, canRetryDisbursement, latestAttempt, toBookingException } from './booking-read-rules';

function attempt(sequence: number, kind: 'book' | 'disburse', outcome: AttemptSummary['outcome'], extra: Partial<AttemptSummary> = {}): AttemptSummary {
  return { sequence, kind, outcome, unavailableCause: null, rejectionCode: null, mismatchFields: null, ...extra };
}

describe('latestAttempt', () => {
  it('is the highest sequence of the kind, whatever the order given', () => {
    const attempts = [attempt(3, 'book', 'rejected'), attempt(1, 'book', 'unavailable'), attempt(2, 'disburse', 'unavailable')];

    expect(latestAttempt(attempts, 'book')?.sequence).toBe(3);
    expect(latestAttempt(attempts, 'disburse')?.sequence).toBe(2);
  });

  it('is null when the case has none of the kind', () => {
    expect(latestAttempt([attempt(1, 'book', 'succeeded')], 'disburse')).toBeNull();
  });
});

describe('canRetryBooking and canRetryDisbursement (the flags on the case page)', () => {
  it('allows the booking retry only for loan operations, on BOOKING_FAILED, after an unavailable book attempt', () => {
    const unavailable = [attempt(1, 'book', 'unavailable', { unavailableCause: 'timeout' })];

    expect(canRetryBooking(Role.LoanOperations, ApplicationStatus.BookingFailed, unavailable)).toBe(true);
    expect(canRetryBooking(Role.LoanOperationsSupervisor, ApplicationStatus.BookingFailed, unavailable)).toBe(false);
    expect(canRetryBooking(Role.LoanOperations, ApplicationStatus.Booked, unavailable)).toBe(false);
    expect(canRetryBooking(Role.LoanOperations, ApplicationStatus.BookingFailed, [])).toBe(false);
  });

  it('allows the payout retry only for loan operations, on BOOKED, with no payout attempt or an unavailable one', () => {
    const booked = attempt(1, 'book', 'succeeded');

    expect(canRetryDisbursement(Role.LoanOperations, ApplicationStatus.Booked, [booked])).toBe(true);
    expect(canRetryDisbursement(Role.LoanOperations, ApplicationStatus.Booked, [booked, attempt(2, 'disburse', 'unavailable')])).toBe(true);
    expect(canRetryDisbursement(Role.LoanOperations, ApplicationStatus.Booked, [booked, attempt(2, 'disburse', 'rejected')])).toBe(false);
    expect(canRetryDisbursement(Role.LoanOperations, ApplicationStatus.Booked, [booked, attempt(2, 'disburse', 'mismatch')])).toBe(false);
    expect(canRetryDisbursement(Role.LoanOperationsSupervisor, ApplicationStatus.Booked, [booked])).toBe(false);
  });
});

describe('toBookingException (loan-booking and loan-disbursement: the same wording as the case page)', () => {
  it('reads a BOOKING_FAILED case as "Booking failed" with the unavailable cause', () => {
    const view = toBookingException(ApplicationStatus.BookingFailed, [attempt(1, 'book', 'unavailable', { unavailableCause: 'timeout' })]);

    expect(view).toEqual({
      kind: 'booking_failed',
      label: 'Booking failed',
      cause: { outcome: 'unavailable', unavailableCause: 'timeout', rejectionCode: null, mismatchFields: [], text: 'timeout' },
    });
  });

  it('names the refusal code of a rejected booking', () => {
    const view = toBookingException(ApplicationStatus.BookingFailed, [attempt(1, 'book', 'rejected', { rejectionCode: 'ALREADY_BOOKED' })]);

    expect(view?.cause?.text).toBe('rejected (ALREADY_BOOKED)');
  });

  it('uses the latest book attempt as the cause', () => {
    const attempts = [attempt(1, 'book', 'unavailable', { unavailableCause: 'outage' }), attempt(2, 'book', 'unavailable', { unavailableCause: 'timeout' })];

    expect(toBookingException(ApplicationStatus.BookingFailed, attempts)?.cause?.text).toBe('timeout');
  });

  it('reads a BOOKED case whose latest payout attempt failed as "Booked, not yet disbursed", for any cause', () => {
    const booked = attempt(1, 'book', 'succeeded');
    const outage = toBookingException(ApplicationStatus.Booked, [booked, attempt(2, 'disburse', 'unavailable', { unavailableCause: 'outage' })]);
    const refused = toBookingException(ApplicationStatus.Booked, [booked, attempt(2, 'disburse', 'rejected', { rejectionCode: 'ALREADY_DISBURSED' })]);
    const differs = toBookingException(ApplicationStatus.Booked, [booked, attempt(2, 'disburse', 'mismatch', { mismatchFields: ['amount'] })]);

    expect(outage).toMatchObject({ kind: 'payout_failed', label: 'Booked, not yet disbursed', cause: { text: 'outage' } });
    expect(refused).toMatchObject({ kind: 'payout_failed', label: 'Booked, not yet disbursed', cause: { text: 'rejected (ALREADY_DISBURSED)' } });
    expect(differs).toMatchObject({ kind: 'payout_failed', label: 'Booked, not yet disbursed', cause: { text: 'mismatch (amount)' } });
  });

  it('reads a BOOKED case with no payout attempt as "Booked, payout not started" with no cause', () => {
    expect(toBookingException(ApplicationStatus.Booked, [attempt(1, 'book', 'succeeded')])).toEqual({
      kind: 'payout_not_started',
      label: 'Booked, payout not started',
      cause: null,
    });
  });

  it('judges a BOOKED case by its latest payout attempt: a retry that failed again keeps it in the list', () => {
    const attempts = [attempt(1, 'book', 'succeeded'), attempt(2, 'disburse', 'unavailable', { unavailableCause: 'outage' }), attempt(3, 'disburse', 'unavailable', { unavailableCause: 'timeout' })];

    expect(toBookingException(ApplicationStatus.Booked, attempts)?.cause?.text).toBe('timeout');
  });

  it.each([
    ApplicationStatus.BookingPendingCheck,
    ApplicationStatus.Disbursed,
    ApplicationStatus.OfferAccepted,
    ApplicationStatus.Referred,
  ])('is not an exception in %s', (status) => {
    expect(toBookingException(status, [attempt(1, 'book', 'succeeded')])).toBeNull();
  });
});
