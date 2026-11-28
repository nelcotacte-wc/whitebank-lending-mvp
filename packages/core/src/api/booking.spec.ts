import {
  BOOKING_MESSAGES,
  mismatchFieldLabel,
  mismatchFieldsText,
  recordsComparisonText,
  scheduleMismatchField,
  type BookingActionResult,
  type MismatchField,
  type SubmitBookingRequest,
} from './booking';

// loan-booking › "F1, a different interest is a mismatch" and "F2, a different last instalment is a
// mismatch"; loan-disbursement › "Payout that differs is shown". The wording is copied from the specs.
describe('mismatch field wording', () => {
  it.each([
    ['interest', 'interest'],
    ['amount', 'amount'],
    ['accountNumber', 'account number'],
    ['destination', 'destination'],
    ['totalOfPayments', 'total of payments'],
    ['monthlyAddOnRatePercent', 'monthly add-on rate'],
  ] as const)('words %s as "%s"', (field, label) => {
    expect(mismatchFieldLabel(field)).toBe(label);
  });

  it('words a schedule line part as the instalment number and the part', () => {
    expect(mismatchFieldLabel('schedule.36.principalPart')).toBe('instalment 36, principal part');
    expect(mismatchFieldLabel('schedule.12.interestPart')).toBe('instalment 12, interest part');
    expect(mismatchFieldLabel('schedule.1.instalment')).toBe('instalment 1, instalment amount');
  });

  it('builds the schedule key the label reads', () => {
    expect(scheduleMismatchField(36, 'principalPart')).toBe('schedule.36.principalPart');
  });

  it('reads an unknown key as itself so a difference is never hidden', () => {
    expect(mismatchFieldLabel('schedule.0.principalPart')).toBe('schedule.0.principalPart');
    expect(mismatchFieldLabel('toString')).toBe('toString');
    expect(mismatchFieldLabel('somethingNew')).toBe('somethingNew');
  });

  it('joins several fields for one line', () => {
    const fields: MismatchField[] = ['interest', 'schedule.36.principalPart'];
    expect(mismatchFieldsText(fields)).toBe('interest, instalment 36, principal part');
  });
});

describe('records agree wording', () => {
  it('reads "Agrees" with no differing field', () => {
    expect(recordsComparisonText([])).toBe('Agrees');
  });

  it('reads "Differs: " and the differing fields', () => {
    expect(recordsComparisonText(['amount'])).toBe('Differs: amount');
  });
});

describe('booking messages', () => {
  it('words the unavailable loan account as loan-disbursement does', () => {
    expect(BOOKING_MESSAGES.loanAccountUnavailable('outage', 'SIM-LA-000001')).toBe(
      'Loan account details are unavailable right now: core banking (simulated) is unavailable (outage). The account SIM-LA-000001 is booked.',
    );
  });
});

describe('booking request and result types', () => {
  it('does not compile a submit without a destination account', () => {
    // @ts-expect-error the destination account is required
    const body: SubmitBookingRequest = { version: 5 };
    expect(body.version).toBe(5);
  });

  it('does not compile an amount-like destination that is a number', () => {
    // @ts-expect-error the destination account is a string of digits
    const body: SubmitBookingRequest = { version: 5, destinationAccount: 100200300401 };
    expect(body.version).toBe(5);
  });

  it('carries the payout note only as the spec words it', () => {
    const result: BookingActionResult = {
      applicationId: '11111111-1111-4111-8111-111111111111',
      status: 'BOOKED',
      version: 6,
      outcome: [],
      payout: 'completed by another request',
    };
    expect(result.payout).toBe('completed by another request');
  });
});
