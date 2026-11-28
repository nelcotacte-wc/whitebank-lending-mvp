import { ValidationFailedError } from '@whitebank-lending-mvp/core';
import { bookingSubmittedReason, maskedDestination } from './booking-reason';
import { assertValidDestinationAccount, isValidDestinationAccount } from './destination-account';

describe('destination account (loan-booking: The payout destination is a synthetic account number of 10 to 16 digits)', () => {
  it.each(['1002003004', '1002003004010000', '100200300401'])('accepts %s', (value) => {
    expect(isValidDestinationAccount(value)).toBe(true);
    expect(() => assertValidDestinationAccount(value)).not.toThrow();
  });

  it.each(['100200300', '10020030040100000', '10020030040A', '1002-0030-0401', '', ' 1002003004', '1002003004\n', 100200300401, null, undefined, {}])(
    'refuses %p with the field error for destinationAccount',
    (value) => {
      expect(isValidDestinationAccount(value)).toBe(false);
      try {
        assertValidDestinationAccount(value);
        throw new Error('expected a refusal');
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationFailedError);
        expect((error as ValidationFailedError).fieldErrors).toEqual([
          { field: 'destinationAccount', message: 'Enter a synthetic account number of 10 to 16 digits.' },
        ]);
      }
    },
  );

  it('never puts the refused value in the error', () => {
    try {
      assertValidDestinationAccount('10020030040A');
    } catch (error) {
      expect(JSON.stringify((error as ValidationFailedError).fieldErrors)).not.toContain('10020030040A');
    }
  });
});

describe('booking history reason (loan-booking: F1, Marco submits Maria Santos\'s booking)', () => {
  it('names the destination by its last four digits only', () => {
    expect(bookingSubmittedReason('100200300401')).toBe('Booking submitted for check. Payout to synthetic account ending 0401.');
    expect(bookingSubmittedReason('100200300401')).not.toContain('1002003004');
  });

  it('masks to the last four digits', () => {
    expect(maskedDestination('1002003004010000')).toBe('0000');
  });
});
