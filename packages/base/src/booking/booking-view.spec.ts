import { ApplicationStatus, Role, toDecimal } from '@whitebank-lending-mvp/core';
import type { BookingAttempt } from './booking-attempt.entity';
import type { BookingCheck } from './booking-check.entity';
import { PAYOUT_PROVIDER_LABEL, storedAccountNumber, toBookingView, toDisbursementView, toUnavailableLoanAccount } from './booking-view';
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

describe('storedAccountNumber (design D9: when the case page reads the core)', () => {
  const booked = attempt(1, { outcome: 'succeeded', unavailableCause: null, loanAccountNumber: 'SIM-LA-100001', resultingStatus: 'BOOKED' });

  it.each([ApplicationStatus.Booked, ApplicationStatus.Disbursed])("is the successful book attempt's number for a %s case", (status) => {
    const failedPayout = attempt(2, { kind: 'disburse', outcome: 'unavailable', loanAccountNumber: 'SIM-LA-100001' });
    expect(storedAccountNumber(status, [booked, failedPayout])).toBe('SIM-LA-100001');
  });

  it.each(['rejected', 'mismatch'])("is the newest book attempt's number for a BOOKING_FAILED case that ended %s", (outcome) => {
    const failed = attempt(2, { outcome, unavailableCause: null, loanAccountNumber: 'SIM-LA-100002' });
    expect(storedAccountNumber(ApplicationStatus.BookingFailed, [attempt(1, {}), failed])).toBe('SIM-LA-100002');
  });

  it('is null for a BOOKING_FAILED case that ended unavailable', () => {
    expect(storedAccountNumber(ApplicationStatus.BookingFailed, [attempt(1, {})])).toBeNull();
  });

  it('is null for a refused booking that named no account', () => {
    const refused = attempt(1, { outcome: 'rejected', unavailableCause: null, rejectionCode: 'INVALID_REQUEST' });
    expect(storedAccountNumber(ApplicationStatus.BookingFailed, [refused])).toBeNull();
  });

  it.each([ApplicationStatus.BookingPendingCheck, ApplicationStatus.OfferAccepted])('is null for a %s case', (status) => {
    expect(storedAccountNumber(status, [booked])).toBeNull();
  });
});

describe('toUnavailableLoanAccount', () => {
  it('names the cause and the booked account number', () => {
    expect(toUnavailableLoanAccount('timeout', 'SIM-LA-100001')).toEqual({ status: 'unavailable', cause: 'timeout', accountNumber: 'SIM-LA-100001' });
  });
});

describe('toDisbursementView (loan-disbursement spec: the case page shows the disbursement)', () => {
  const paid = attempt(2, {
    kind: 'disburse',
    outcome: 'succeeded',
    unavailableCause: null,
    loanAccountNumber: 'SIM-LA-100001',
    netAmount: toDecimal('147000'),
    processingFee: toDecimal('3000'),
    disbursementReference: 'SIM-DB-100001',
    disbursedAmount: toDecimal('147000'),
    resultingStatus: 'DISBURSED',
    createdAt: new Date('2026-12-01T10:05:00.000Z'),
  });

  it("shows the succeeded payout with amounts as strings, the booking's destination and the Simulated label", () => {
    expect(toDisbursementView(booking, [attempt(1, {}), paid])).toEqual({
      reference: 'SIM-DB-100001',
      accountNumber: 'SIM-LA-100001',
      netAmount: '147000.00',
      processingFeeDeducted: '3000.00',
      destinationAccount: '100200300401',
      disbursedAt: '2026-12-01T10:05:00.000Z',
      provider: PAYOUT_PROVIDER_LABEL,
      simulated: true,
    });
    expect(PAYOUT_PROVIDER_LABEL).toBe('Simulated disbursement');
  });

  it('is null when no payout succeeded, even if one differed or failed', () => {
    const differed = attempt(2, { kind: 'disburse', outcome: 'mismatch', unavailableCause: null, disbursementReference: 'SIM-DB-100002' });
    expect(toDisbursementView(booking, [attempt(1, {}), differed])).toBeNull();
    expect(toDisbursementView(booking, [])).toBeNull();
  });

  it('refuses a succeeded payout that lost its figures (a defect)', () => {
    expect(() => toDisbursementView(booking, [{ ...paid, netAmount: null }])).toThrow('missing');
  });
});
