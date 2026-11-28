import { Role } from '@whitebank-lending-mvp/core';
import { bookingActionFingerprint } from './booking-action-fingerprint';
import { bookingActionResult } from './booking-action-result';
import type { BookingAttempt } from './booking-attempt.entity';
import type { BookingRequestOutcome } from './booking-request-outcome.entity';

const directory = new Map([['u-5', { displayName: 'Ella Reyes', role: Role.LoanOperationsSupervisor }]]);

function attempt(sequence: number, overrides: Partial<BookingAttempt> = {}): BookingAttempt {
  return {
    sequence,
    kind: 'book',
    requestKind: 'check',
    outcome: 'succeeded',
    unavailableCause: null,
    rejectionCode: null,
    mismatchFields: null,
    loanAccountNumber: 'SIM-LA-000001',
    netAmount: null,
    processingFee: null,
    disbursementReference: null,
    disbursedAmount: null,
    resultingStatus: 'BOOKED',
    resultingVersion: 6,
    triggeredBy: 'u-5',
    createdAt: new Date('2026-12-01T09:00:00.000Z'),
    ...overrides,
  } as BookingAttempt;
}

const lostRace = { resultingStatus: 'BOOKED', resultingVersion: 6 } as BookingRequestOutcome;

describe('bookingActionResult (design D4 step 7, D8: the result is the last record the request wrote)', () => {
  it('takes status and version from the newest attempt, and lists the attempts oldest first', () => {
    const payout = attempt(2, { kind: 'disburse', resultingStatus: 'DISBURSED', resultingVersion: 7 });
    const result = bookingActionResult('a-1', [payout, attempt(1)], null, directory);

    expect(result).toMatchObject({ applicationId: 'a-1', status: 'DISBURSED', version: 7 });
    expect(result.outcome).toHaveLength(2);
    expect((result.outcome as readonly { sequence: number }[]).map((view) => view.sequence)).toEqual([1, 2]);
    expect(result).not.toHaveProperty('payout');
  });

  it('takes the outcome row, not a later attempt, when the payout was completed by another request', () => {
    const result = bookingActionResult('a-1', [attempt(1)], lostRace, directory);
    expect(result).toMatchObject({ status: 'BOOKED', version: 6, payout: 'completed by another request' });
    expect(result.outcome).toHaveLength(1);
  });

  it('keeps a failed payout attempt at the booking version', () => {
    const failed = attempt(2, { kind: 'disburse', outcome: 'unavailable', unavailableCause: 'outage' });
    expect(bookingActionResult('a-1', [attempt(1), failed], null, directory)).toMatchObject({ status: 'BOOKED', version: 6 });
  });

  it('is deterministic, so a replay equals the first answer', () => {
    const records = [attempt(1)];
    expect(bookingActionResult('a-1', records, null, directory)).toEqual(bookingActionResult('a-1', records, null, directory));
  });

  it('refuses to build a result from no records', () => {
    expect(() => bookingActionResult('a-1', [], null, directory)).toThrow('no record');
  });
});

describe('bookingActionFingerprint (design D8)', () => {
  const id = 'a1000000-0000-4000-8000-000000000401';
  it('is bound to the action, case and version', () => {
    const check = bookingActionFingerprint('check', id, { version: 5 });
    expect(bookingActionFingerprint('check', id, { version: 5 })).toBe(check);
    expect(bookingActionFingerprint('check', id.toUpperCase(), { version: 5 })).toBe(check);
    expect(bookingActionFingerprint('booking_retry', id, { version: 5 })).not.toBe(check);
    expect(bookingActionFingerprint('check', id, { version: 6 })).not.toBe(check);
    expect(bookingActionFingerprint('check', 'a1000000-0000-4000-8000-000000000402', { version: 5 })).not.toBe(check);
  });
});
