import { BOOKING_MESSAGES, type BookingAttemptView, BookingAttemptOutcome } from '@whitebank-lending-mvp/core/api';
import { describe, expect, it } from 'vitest';
import { bookingFailureMessage, payoutStatusText } from './booking-text';

const ATTEMPT: BookingAttemptView = {
  sequence: 1,
  kind: 'book',
  requestKind: 'check',
  outcome: BookingAttemptOutcome.Unavailable,
  unavailableCause: 'timeout',
  rejectionCode: null,
  mismatchFields: [],
  accountNumber: null,
  netAmount: null,
  processingFee: null,
  disbursementReference: null,
  disbursedAmount: null,
  resultingStatus: 'BOOKING_FAILED',
  resultingVersion: 6,
  triggeredBy: { displayName: 'Ella Reyes', roleLabel: 'Loan operations supervisor' },
  createdAt: '2026-11-28T03:00:00.000Z',
};

describe('the failure words of an unavailable attempt', () => {
  it.each(['outage', 'timeout'] as const)('use the attempt\'s own cause (%s) for a booking', (cause) => {
    expect(bookingFailureMessage({ ...ATTEMPT, unavailableCause: cause })).toBe(BOOKING_MESSAGES.bookingUnavailable(cause));
  });

  it.each(['outage', 'timeout'] as const)('use the attempt\'s own cause (%s) for a payout', (cause) => {
    const attempt = { ...ATTEMPT, kind: 'disburse' as const, unavailableCause: cause };

    expect(payoutStatusText(attempt).message).toBe(BOOKING_MESSAGES.payoutUnavailable(cause));
  });

  it('refuse to guess a cause when an unavailable attempt names none, rather than say no account was created', () => {
    const causeless = { ...ATTEMPT, unavailableCause: null };

    expect(() => bookingFailureMessage(causeless)).toThrow(/names no cause/);
    expect(() => payoutStatusText({ ...causeless, kind: 'disburse' })).toThrow(/names no cause/);
  });
});
