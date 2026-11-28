import {
  type CoreBankingPort,
  type CreateLoanAccountRequest,
  type LoanAccount,
  type PortCallOptions,
  ServiceRejectedError,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import { toDecimal } from '@whitebank-lending-mvp/core';
import { Offer } from '../offers/offer.entity';
import { bookAttemptColumns, checkReasonFor, CoreBookingCall, loanAccountRequestFor } from './core-booking-call';

const TIMEOUT_MS = 50;
const LINES = [
  { instalmentNumber: 1, dueDate: '2027-01-28', instalment: '5000.00', principalPart: '4000.00', interestPart: '1000.00' },
  { instalmentNumber: 2, dueDate: '2027-02-28', instalment: '5000.00', principalPart: '4000.00', interestPart: '1000.00' },
];

const offer = Object.assign(new Offer(), {
  amount: toDecimal('10000.00'),
  tenorMonths: 2,
  monthlyAddOnRate: toDecimal('1.6'),
  processingFeeRate: toDecimal('2'),
  interest: toDecimal('2000.00'),
  totalOfPayments: toDecimal('10000.00'),
  processingFee: toDecimal('200.00'),
  schedule: LINES,
});

function account(overrides: Partial<LoanAccount> = {}): LoanAccount {
  return {
    simulated: true,
    provider: 'Simulated core banking',
    reference: 'SIM-LA-000001',
    accountNumber: 'SIM-LA-000001',
    externalReference: 'app',
    borrowerReference: 'borrower',
    principal: '10000.00',
    tenorMonths: 2,
    monthlyAddOnRatePercent: '1.6000',
    processingFeeRatePercent: '2.0000',
    interest: '2000.00',
    totalOfPayments: '10000.00',
    processingFee: '200.00',
    valueDate: '2026-12-01',
    maturityDate: '2027-02-28',
    createdAt: '2026-12-01T00:00:00.000Z',
    schedule: LINES,
    ...overrides,
  };
}

/** A core that records every createLoanAccount call with its options, then behaves as `behaviour` says. */
function recordingCore(behaviour: (request: CreateLoanAccountRequest, options: PortCallOptions | undefined) => Promise<LoanAccount>) {
  const calls: { request: CreateLoanAccountRequest; options: PortCallOptions | undefined }[] = [];
  const port = {
    createLoanAccount: (request: CreateLoanAccountRequest, options?: PortCallOptions) => {
      calls.push({ request, options });
      return behaviour(request, options);
    },
  } as unknown as CoreBankingPort;
  return { calls, call: new CoreBookingCall(port, TIMEOUT_MS) };
}

const application = { id: 'a1000000-0000-4000-8000-000000000001', applicantId: 'b1000000-0000-4000-8000-000000000002' };
const booking = { bookingKey: 'c1000000-0000-4000-8000-000000000003' };
const request = loanAccountRequestFor('t-1', application, booking, offer);

describe('loanAccountRequestFor (loan-booking spec: the request is built from the stored records)', () => {
  it('sends key B, the case and applicant as opaque references and the offer figures as decimal strings', () => {
    expect(request).toEqual({
      tenantId: 't-1',
      idempotencyKey: booking.bookingKey,
      externalReference: application.id,
      borrowerReference: application.applicantId,
      principal: '10000.00',
      tenorMonths: 2,
      monthlyAddOnRatePercent: '1.6000',
      processingFeeRatePercent: '2.0000',
    });
  });
});

describe('CoreBookingCall', () => {
  it('passes an AbortSignal on every createLoanAccount call (G-14)', async () => {
    const core = recordingCore(() => Promise.resolve(account()));
    await core.call.book(request, offer);
    await core.call.book(request, offer);
    expect(core.calls).toHaveLength(2);
    for (const { options } of core.calls) {
      expect(options?.signal).toBeInstanceOf(AbortSignal);
    }
    expect(core.calls[0]?.request).toEqual(core.calls[1]?.request);
  });

  it('classifies an account that agrees with the offer as succeeded, with the net amount and fee from the account', async () => {
    const { call } = recordingCore(() => Promise.resolve(account({ interest: '2000.0' })));
    await expect(call.book(request, offer)).resolves.toMatchObject({ outcome: 'succeeded', netAmount: '9800.00', processingFee: '200.00' });
  });

  it('ignores dates: a later value date still agrees', async () => {
    const { call } = recordingCore(() => Promise.resolve(account({ valueDate: '2026-12-31', maturityDate: '2027-03-31' })));
    await expect(call.book(request, offer)).resolves.toMatchObject({ outcome: 'succeeded' });
  });

  it('classifies a differing figure as mismatch, naming the field and keeping the account', async () => {
    const booked = account({ interest: '2000.01' });
    const { call } = recordingCore(() => Promise.resolve(booked));
    await expect(call.book(request, offer)).resolves.toEqual({ outcome: 'mismatch', fields: ['interest'], account: booked });
  });

  it.each(['outage', 'timeout'] as const)('classifies a %s as unavailable with its cause', async (cause) => {
    const { call } = recordingCore(() => Promise.reject(new ServiceUnavailableError('core_banking', cause)));
    await expect(call.book(request, offer)).resolves.toEqual({ outcome: 'unavailable', cause });
  });

  it('classifies a call that never answers as unavailable (timeout) when the deadline passes', async () => {
    const { call } = recordingCore((_request, options) => new Promise((_resolve, reject) => options?.signal?.addEventListener('abort', () => reject(new Error('aborted')))));
    await expect(call.book(request, offer)).resolves.toEqual({ outcome: 'unavailable', cause: 'timeout' });
  });

  it('classifies a refusal as rejected, with the existing account for ALREADY_BOOKED', async () => {
    const { call } = recordingCore(() => Promise.reject(new ServiceRejectedError('core_banking', 'ALREADY_BOOKED', { existingReference: 'SIM-LA-000009' })));
    await expect(call.book(request, offer)).resolves.toEqual({ outcome: 'rejected', code: 'ALREADY_BOOKED', existingAccountNumber: 'SIM-LA-000009' });
  });

  it('stores no account number for a refusal that names none', async () => {
    const { call } = recordingCore(() => Promise.reject(new ServiceRejectedError('core_banking', 'INVALID_REQUEST', { fields: ['principal'] })));
    await expect(call.book(request, offer)).resolves.toEqual({ outcome: 'rejected', code: 'INVALID_REQUEST', existingAccountNumber: null });
  });

  it('throws anything that is not an answer, a refusal or an outage', async () => {
    const { call } = recordingCore(() => Promise.reject(new TypeError('a bug')));
    await expect(call.book(request, offer)).rejects.toThrow('a bug');
  });
});

describe('attempt columns and history reasons by answer (loan-booking spec, R2-A wording: no person is named)', () => {
  const booked = account();
  it('succeeded stores the account and the net figures', () => {
    const answer = { outcome: 'succeeded', account: booked, netAmount: '9800.00', processingFee: '200.00' } as const;
    expect(bookAttemptColumns(answer)).toMatchObject({ outcome: 'succeeded', loanAccountNumber: 'SIM-LA-000001' });
    expect(checkReasonFor(answer)).toBe('Checked and booked. Loan account SIM-LA-000001 (Simulated core banking).');
  });
  it('unavailable stores the cause', () => {
    expect(bookAttemptColumns({ outcome: 'unavailable', cause: 'timeout' })).toEqual({ outcome: 'unavailable', unavailableCause: 'timeout' });
    expect(checkReasonFor({ outcome: 'unavailable', cause: 'outage' })).toBe('Core banking (simulated) is unavailable (outage); no account was created.');
    expect(checkReasonFor({ outcome: 'unavailable', cause: 'timeout' })).toBe(
      'Core banking (simulated) did not answer in time (timeout); the outcome is unknown. A retry with the same key is safe.',
    );
  });
  it('rejected stores the code and any existing account', () => {
    const answer = { outcome: 'rejected', code: 'ALREADY_BOOKED', existingAccountNumber: 'SIM-LA-000009' } as const;
    expect(bookAttemptColumns(answer)).toEqual({ outcome: 'rejected', rejectionCode: 'ALREADY_BOOKED', loanAccountNumber: 'SIM-LA-000009' });
    expect(checkReasonFor(answer)).toBe('Core banking (simulated) refused the booking (ALREADY_BOOKED, account SIM-LA-000009).');
    expect(checkReasonFor({ outcome: 'rejected', code: 'INVALID_REQUEST', existingAccountNumber: null })).toBe(
      'Core banking (simulated) refused the booking (INVALID_REQUEST).',
    );
  });
  it('mismatch stores the fields and the account, and the reason names the fields in staff words', () => {
    const answer = { outcome: 'mismatch', fields: ['interest', 'schedule.36.principalPart'], account: booked } as const;
    expect(bookAttemptColumns(answer)).toEqual({ outcome: 'mismatch', mismatchFields: ['interest', 'schedule.36.principalPart'], loanAccountNumber: 'SIM-LA-000001' });
    expect(checkReasonFor(answer)).toBe("The booked account doesn't match the accepted offer (interest, instalment 36, principal part). Account SIM-LA-000001.");
  });
});
