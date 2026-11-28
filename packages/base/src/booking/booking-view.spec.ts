import { Role, toDecimal } from '@whitebank-lending-mvp/core';
import type { BookingAttempt } from './booking-attempt.entity';
import type { BookingCheck } from './booking-check.entity';
import { toBookingView } from './booking-view';
import type { Booking } from './booking.entity';

const booking = { id: 'k-1', makerId: 'u-3', destinationAccount: '100200300401', createdAt: new Date('2026-12-01T09:00:00.000Z') } as Booking;
const directory = new Map([
  ['u-3', { displayName: 'Marco Bautista', role: Role.LoanOperations }],
  ['u-5', { displayName: 'Ella Reyes', role: Role.LoanOperationsSupervisor }],
]);

function attempt(sequence: number, overrides: object): BookingAttempt {
  return {
    sequence,
    kind: 'book',
    requestKind: 'check',
    outcome: 'unavailable',
    unavailableCause: 'outage',
    rejectionCode: null,
    mismatchFields: null,
    loanAccountNumber: null,
    netAmount: null,
    processingFee: null,
    disbursementReference: null,
    disbursedAmount: null,
    resultingStatus: 'BOOKING_FAILED',
    resultingVersion: 6,
    triggeredBy: 'u-5',
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    ...overrides,
  } as BookingAttempt;
}

describe('toBookingView', () => {
  it('shows a submitted booking with its maker, no checker and no attempts', () => {
    expect(toBookingView(booking, directory, null, [])).toEqual({
      id: 'k-1',
      maker: { displayName: 'Marco Bautista', roleLabel: 'Loan operations' },
      checker: null,
      destinationAccount: '100200300401',
      createdAt: '2026-12-01T09:00:00.000Z',
      checkedAt: null,
      attempts: [],
    });
  });

  it('shows the checker and the attempts oldest first, with amounts as two-decimal strings', () => {
    const check = { checkerId: 'u-5', createdAt: new Date('2026-12-01T10:00:00.000Z') } as BookingCheck;

    const view = toBookingView(booking, directory, check, [
      attempt(2, {
        requestKind: 'booking_retry',
        triggeredBy: 'u-3',
        outcome: 'succeeded',
        unavailableCause: null,
        netAmount: toDecimal('147000'),
        processingFee: toDecimal('3000'),
        loanAccountNumber: 'SIM-LA-100001',
      }),
      attempt(1, {}),
    ]);

    expect(view.checker).toEqual({ displayName: 'Ella Reyes', roleLabel: 'Loan operations supervisor' });
    expect(view.checkedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(view.attempts.map((a) => a.sequence)).toEqual([1, 2]);
    expect(view.attempts[0]?.triggeredBy).toEqual({ displayName: 'Ella Reyes', roleLabel: 'Loan operations supervisor' });
    expect(view.attempts[1]).toMatchObject({ netAmount: '147000.00', processingFee: '3000.00', accountNumber: 'SIM-LA-100001', mismatchFields: [] });
    expect(view.attempts[1]?.triggeredBy.roleLabel).toBe('Loan operations');
  });

  it('labels a payout retry with the role its user holds now', () => {
    const view = toBookingView(booking, directory, null, [attempt(3, { kind: 'disburse', requestKind: 'payout_retry', triggeredBy: 'u-5' })]);

    expect(view.attempts[0]?.triggeredBy.roleLabel).toBe('Loan operations supervisor');
  });
});
