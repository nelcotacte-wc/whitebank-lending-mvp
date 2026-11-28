import {
  APPLICATION_LIST_VIEWS,
  ApplicationListView,
  BOOKING_EXCEPTION_LABELS,
  BOOKING_MESSAGES,
  bookingAttemptCauseText,
  DESTINATION_ACCOUNT_PATTERN,
  isMismatchField,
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

describe('isMismatchField', () => {
  it.each(['interest', 'accountNumber', 'destination', 'schedule.1.instalment', 'schedule.36.principalPart', 'schedule.12.interestPart'])(
    'accepts %s',
    (value) => {
      expect(isMismatchField(value)).toBe(true);
    },
  );

  it.each(['', 'toString', 'schedule.0.instalment', 'schedule.3.dueDate', 'schedule.x.instalment', 'Interest', 42, null, undefined])(
    'refuses %p',
    (value) => {
      expect(isMismatchField(value)).toBe(false);
    },
  );
});

describe('DESTINATION_ACCOUNT_PATTERN', () => {
  it.each(['1234567890', '1234567890123456'])('accepts %s', (value) => {
    expect(DESTINATION_ACCOUNT_PATTERN.test(value)).toBe(true);
  });

  it.each(['123456789', '12345678901234567', '12345 67890', 'abcdefghij', '1234567890\n'])('refuses %p', (value) => {
    expect(DESTINATION_ACCOUNT_PATTERN.test(value)).toBe(false);
  });
});

describe('ApplicationListView', () => {
  it('lists every view the API accepts, derived from the named views', () => {
    expect(ApplicationListView.BookingExceptions).toBe('booking-exceptions');
    expect(APPLICATION_LIST_VIEWS).toEqual(['booking-exceptions']);
  });
});

describe('booking messages', () => {
  it('words a loan account the core holds no record of honestly, not as an outage', () => {
    const text = BOOKING_MESSAGES.loanAccountUnavailable('not_found', 'SIM-LA-000001');
    expect(text).toBe(
      'Loan account details are unavailable: core banking (simulated) holds no record of account SIM-LA-000001, which this case records as booked.',
    );
    expect(text).not.toContain('outage');
  });

  it('words the unavailable loan account as loan-disbursement does', () => {
    expect(BOOKING_MESSAGES.loanAccountUnavailable('outage', 'SIM-LA-000001')).toBe(
      'Loan account details are unavailable right now: core banking (simulated) is unavailable (outage). The account SIM-LA-000001 is booked.',
    );
  });
});

describe('booking failure messages (loan-booking spec, exact sentences)', () => {
  const escalate = "Retrying will not help. Escalate this case; it can't be resolved in this release.";

  it('words a booking that got no answer: an outage created nothing', () => {
    expect(BOOKING_MESSAGES.bookingUnavailable('outage')).toBe(
      'Core banking (simulated) is unavailable (outage). No account was created. Retry the booking when it is back.',
    );
  });

  it('words a booking that timed out: the outcome is unknown and the retry is safe', () => {
    expect(BOOKING_MESSAGES.bookingUnavailable('timeout')).toBe(
      'Booking not confirmed by core banking (simulated): it did not answer in time. The outcome is unknown. Retrying with the same key is safe and cannot create a second account.',
    );
  });

  it('words a refusal with its code and the account it named', () => {
    expect(BOOKING_MESSAGES.bookingRejected('ALREADY_BOOKED', 'SIM-LA-000001')).toBe(
      `Core banking (simulated) refused the booking (ALREADY_BOOKED, account SIM-LA-000001). ${escalate}`,
    );
  });

  it('words a refusal that names only a code, or nothing', () => {
    expect(BOOKING_MESSAGES.bookingRejected('ALREADY_BOOKED', null)).toBe(
      `Core banking (simulated) refused the booking (ALREADY_BOOKED). ${escalate}`,
    );
    expect(BOOKING_MESSAGES.bookingRejected(null, null)).toBe(`Core banking (simulated) refused the booking. ${escalate}`);
  });

  it('words a mismatch with the differing fields and the account', () => {
    expect(BOOKING_MESSAGES.bookingMismatch(['interest', 'schedule.36.principalPart'], 'SIM-LA-000001')).toBe(
      `The account core banking (simulated) created doesn't match the accepted offer (interest, instalment 36, principal part). Account SIM-LA-000001. ${escalate}`,
    );
    expect(BOOKING_MESSAGES.bookingMismatch([], null)).toBe(`The account core banking (simulated) created doesn't match the accepted offer. ${escalate}`);
  });

  it('words a case with no recorded attempt', () => {
    expect(BOOKING_MESSAGES.bookingFailedNoAttempt).toBe('Booking failed. No attempt is recorded for this case.');
  });
});

describe('payout failure messages (loan-disbursement spec and accepted wording)', () => {
  const escalate = "Retrying will not help. Escalate this case; it can't be resolved in this release.";

  it('words a payout that was never started', () => {
    expect(BOOKING_MESSAGES.payoutNotStarted).toBe('Retry the disbursement; the same key cannot pay twice.');
  });

  it('words an unavailable payout service', () => {
    expect(BOOKING_MESSAGES.payoutUnavailable('outage')).toBe(
      'Disbursement (simulated) is unavailable (outage). Retry the disbursement; the same key cannot pay twice.',
    );
  });

  it('words a payout that timed out: it may or may not have been made', () => {
    expect(BOOKING_MESSAGES.payoutUnavailable('timeout')).toBe(
      'Disbursement (simulated) did not answer in time (timeout). The payout may or may not have been made. Retry the disbursement; the same key cannot pay twice.',
    );
  });

  it('words a refused payout with and without its code', () => {
    expect(BOOKING_MESSAGES.payoutRejected('DESTINATION_CLOSED')).toBe(`Disbursement (simulated) refused the payout (DESTINATION_CLOSED). ${escalate}`);
    expect(BOOKING_MESSAGES.payoutRejected(null)).toBe(`Disbursement (simulated) refused the payout. ${escalate}`);
  });

  it('words a payout that differs from the loan account', () => {
    expect(BOOKING_MESSAGES.payoutMismatch(['amount', 'destination'], 'SIM-LA-000001')).toBe(
      `The payout disbursement (simulated) made doesn't match the loan account (amount, destination). Account SIM-LA-000001. ${escalate}`,
    );
    expect(BOOKING_MESSAGES.payoutMismatch([], null)).toBe(`The payout disbursement (simulated) made doesn't match the loan account. ${escalate}`);
  });

  it('words the retry notices', () => {
    expect(BOOKING_MESSAGES.retryDidNotSucceed).toBe('The retry did not succeed. The attempt is listed on this page.');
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

// loan-booking and loan-disbursement: the booking exceptions list words each row as the case page does.
describe('booking exception wording', () => {
  it('words the three exceptions as the specs do', () => {
    expect(BOOKING_EXCEPTION_LABELS).toEqual({
      booking_failed: 'Booking failed',
      payout_failed: 'Booked, not yet disbursed',
      payout_not_started: 'Booked, payout not started',
    });
  });

  it.each([
    [{ outcome: 'unavailable', unavailableCause: 'timeout', rejectionCode: null, mismatchFields: [] }, 'timeout'],
    [{ outcome: 'unavailable', unavailableCause: 'outage', rejectionCode: null, mismatchFields: [] }, 'outage'],
    [{ outcome: 'rejected', unavailableCause: null, rejectionCode: 'ALREADY_BOOKED', mismatchFields: [] }, 'rejected (ALREADY_BOOKED)'],
    [{ outcome: 'mismatch', unavailableCause: null, rejectionCode: null, mismatchFields: ['interest', 'schedule.36.principalPart'] }, 'mismatch (interest, instalment 36, principal part)'],
  ] as const)('words the cause of %j as "%s"', (attempt, text) => {
    expect(bookingAttemptCauseText({ ...attempt, mismatchFields: [...attempt.mismatchFields] })).toBe(text);
  });

  it('words the invalid view message from the views the API has', () => {
    expect(BOOKING_MESSAGES.listViewInvalid).toBe('The view must be one of: booking-exceptions.');
  });
});
