import type { Disbursement, LoanAccount, ScheduleLine } from '@whitebank-lending-mvp/contracts';
import { type MismatchField, toDecimal } from '@whitebank-lending-mvp/core';
import { Offer } from '../offers/offer.entity';
import { compareApprovedTerms, compareBookedAccount, comparePayout, comparePayoutRecord } from './booking-comparison';

// F2: 120000.00 over 12 months at 1.6% a month add-on, 2% fee. Interest 23040.00, total 143040.00,
// every instalment 11920.00 = 10000.00 principal + 1920.00 interest.
const TENOR = 12;

function scheduleLines(): ScheduleLine[] {
  return Array.from({ length: TENOR }, (_unused, index) => ({
    instalmentNumber: index + 1,
    dueDate: `2027-${String(index + 1).padStart(2, '0')}-28`,
    instalment: '11920.00',
    principalPart: '10000.00',
    interestPart: '1920.00',
  }));
}

function offerF2(): Offer {
  return Object.assign(new Offer(), {
    id: 'o1000000-0000-4000-8000-000000000001',
    amount: toDecimal('120000.00'),
    tenorMonths: TENOR,
    monthlyAddOnRate: toDecimal('1.6000'),
    processingFeeRate: toDecimal('2.0000'),
    interest: toDecimal('23040.00'),
    totalOfPayments: toDecimal('143040.00'),
    processingFee: toDecimal('2400.00'),
    instalmentCount: TENOR,
    valueDate: '2026-11-28',
    maturityDate: '2027-11-28',
    schedule: scheduleLines(),
  });
}

function accountF2(overrides: Partial<LoanAccount> = {}): LoanAccount {
  return {
    simulated: true,
    provider: 'Simulated core banking',
    reference: 'SIM-LA-000001',
    accountNumber: 'SIM-LA-000001',
    externalReference: 'booking-key',
    borrowerReference: 'borrower',
    principal: '120000.00',
    tenorMonths: TENOR,
    monthlyAddOnRatePercent: '1.6',
    processingFeeRatePercent: '2',
    interest: '23040.00',
    totalOfPayments: '143040.00',
    processingFee: '2400.00',
    valueDate: '2026-11-28',
    maturityDate: '2027-11-28',
    createdAt: '2026-11-28T00:00:00.000Z',
    schedule: scheduleLines(),
    ...overrides,
  };
}

function withLine(index: number, change: Partial<ScheduleLine>): ScheduleLine[] {
  return scheduleLines().map((line, position) => (position === index ? { ...line, ...change } : line));
}

describe('compareBookedAccount (design D6)', () => {
  it('reports nothing for an account that agrees with the offer', () => {
    expect(compareBookedAccount(offerF2(), accountF2())).toEqual([]);
  });

  it('compares by value: "120000.0", "1.60" and "2400" equal the stored 120000.00, 1.6000 and 2400.00', () => {
    const account = accountF2({ principal: '120000.0', monthlyAddOnRatePercent: '1.60', processingFee: '2400', interest: '23040.000', totalOfPayments: '143040.0' });

    expect(compareBookedAccount(offerF2(), account)).toEqual([]);
  });

  it('compares line amounts by value as well', () => {
    const account = accountF2({ schedule: withLine(4, { instalment: '11920.0', principalPart: '10000', interestPart: '1920.000' }) });

    expect(compareBookedAccount(offerF2(), account)).toEqual([]);
  });

  it.each<[MismatchField, Partial<LoanAccount>]>([
    ['principal', { principal: '120000.01' }],
    ['tenorMonths', { tenorMonths: 11 }],
    ['monthlyAddOnRatePercent', { monthlyAddOnRatePercent: '1.61' }],
    ['processingFeeRatePercent', { processingFeeRatePercent: '2.01' }],
    ['interest', { interest: '23040.01' }],
    ['totalOfPayments', { totalOfPayments: '143040.01' }],
    ['processingFee', { processingFee: '2400.01' }],
  ])('reports %s when only that figure differs', (field, change) => {
    expect(compareBookedAccount(offerF2(), accountF2(change))).toEqual([field]);
  });

  it('reports instalmentCount when the account has fewer lines, and compares the lines both have', () => {
    const account = accountF2({ schedule: scheduleLines().slice(0, 11) });

    expect(compareBookedAccount(offerF2(), account)).toEqual(['instalmentCount']);
  });

  it('reports instalmentCount when the account has more lines', () => {
    const extra: ScheduleLine = { instalmentNumber: 13, dueDate: '2027-13-28', instalment: '1.00', principalPart: '1.00', interestPart: '0.00' };

    expect(compareBookedAccount(offerF2(), accountF2({ schedule: [...scheduleLines(), extra] }))).toEqual(['instalmentCount']);
  });

  it.each([
    ['instalment', 'schedule.1.instalment'],
    ['principalPart', 'schedule.1.principalPart'],
    ['interestPart', 'schedule.1.interestPart'],
  ] as const)('a one-line difference in %s is reported as %s and nothing else', (part, key) => {
    const account = accountF2({ schedule: withLine(0, { [part]: '0.01' }) });

    expect(compareBookedAccount(offerF2(), account)).toEqual([key]);
  });

  it('names the line by its position, for example the 12th line principal part', () => {
    const account = accountF2({ schedule: withLine(11, { principalPart: '10000.01' }) });

    expect(compareBookedAccount(offerF2(), account)).toEqual(['schedule.12.principalPart']);
  });

  it('reports several differences figures first, then lines in order', () => {
    const account = accountF2({ interest: '1.00', schedule: withLine(2, { interestPart: '1.00', instalment: '1.00' }) });

    expect(compareBookedAccount(offerF2(), account)).toEqual(['interest', 'schedule.3.instalment', 'schedule.3.interestPart']);
  });

  it('never compares the value date, the maturity date or any due date', () => {
    const account = accountF2({
      valueDate: '2030-01-01',
      maturityDate: '2031-01-01',
      schedule: scheduleLines().map((line) => ({ ...line, dueDate: '2030-06-15' })),
    });

    expect(compareBookedAccount(offerF2(), account)).toEqual([]);
  });
});

function disbursement(overrides: Partial<Disbursement> = {}): Disbursement {
  return {
    simulated: true,
    provider: 'Simulated disbursement',
    reference: 'SIM-DB-000001',
    accountNumber: 'SIM-LA-000001',
    amount: '117600.00',
    destinationAccount: '100200300401',
    disbursedAt: '2026-11-28T00:00:00.000Z',
    ...overrides,
  };
}

const EXPECTED = { netAmount: '117600.00', accountNumber: 'SIM-LA-000001', destinationAccount: '100200300401' } as const;

describe('comparePayout (design D6)', () => {
  it('reports nothing for a payout that matches', () => {
    expect(comparePayout(EXPECTED, disbursement())).toEqual([]);
  });

  it('compares the amount by value: "117600.0" equals "117600.00"', () => {
    expect(comparePayout(EXPECTED, disbursement({ amount: '117600.0' }))).toEqual([]);
  });

  it('reports amount when the payout paid another amount, even by a centavo', () => {
    expect(comparePayout(EXPECTED, disbursement({ amount: '117600.01' }))).toEqual(['amount']);
  });

  it('reports the gross principal as an amount difference (the fee was not deducted)', () => {
    expect(comparePayout(EXPECTED, disbursement({ amount: '120000.00' }))).toEqual(['amount']);
  });

  it('reports accountNumber when another account was paid', () => {
    expect(comparePayout(EXPECTED, disbursement({ accountNumber: 'SIM-LA-000002' }))).toEqual(['accountNumber']);
  });

  it('reports destination when another settlement account was paid, as text (leading zeros count)', () => {
    expect(comparePayout(EXPECTED, disbursement({ destinationAccount: '100200300402' }))).toEqual(['destination']);
    expect(comparePayout({ ...EXPECTED, destinationAccount: '0100200300401' }, disbursement({ destinationAccount: '100200300401' }))).toEqual(['destination']);
  });

  it('reports every differing field, in the order amount, accountNumber, destination', () => {
    const result = comparePayout(EXPECTED, disbursement({ amount: '1.00', accountNumber: 'X', destinationAccount: '1002003004' }));

    expect(result).toEqual(['amount', 'accountNumber', 'destination']);
  });

  it('ignores the reference and the payout time', () => {
    expect(comparePayout(EXPECTED, disbursement({ reference: 'SIM-DB-999999', disbursedAt: '2031-01-01T00:00:00.000Z' }))).toEqual([]);
  });
});

describe('compareApprovedTerms (loan-disbursement: decision or approved terms against the offer)', () => {
  it('reports nothing when the offer carries the terms, comparing the amount by value', () => {
    expect(compareApprovedTerms({ amount: '120000.0', tenorMonths: TENOR }, offerF2())).toEqual([]);
    expect(compareApprovedTerms({ amount: toDecimal('120000'), tenorMonths: TENOR }, offerF2())).toEqual([]);
  });

  it('reports amount, then tenorMonths, when they differ', () => {
    expect(compareApprovedTerms({ amount: '120000.01', tenorMonths: TENOR }, offerF2())).toEqual(['amount']);
    expect(compareApprovedTerms({ amount: '120000.00', tenorMonths: 24 }, offerF2())).toEqual(['tenorMonths']);
    expect(compareApprovedTerms({ amount: '100000.00', tenorMonths: 24 }, offerF2())).toEqual(['amount', 'tenorMonths']);
  });
});

describe('comparePayoutRecord (loan-disbursement: payout against the loan account)', () => {
  const account = { principal: '120000.00', processingFee: '2400.00' };

  it('agrees for a payout of principal minus fee that stored no differing field', () => {
    expect(comparePayoutRecord({ mismatchFields: null, disbursedAmount: toDecimal('117600.00') }, account)).toEqual([]);
  });

  it('reports amount for a payout of another amount, even by a centavo', () => {
    expect(comparePayoutRecord({ mismatchFields: ['amount'], disbursedAmount: toDecimal('117600.01') }, account)).toEqual(['amount']);
  });

  it('checks the amount against the account read now, when a payout stored no differing field', () => {
    expect(comparePayoutRecord({ mismatchFields: null, disbursedAmount: toDecimal('117600.01') }, account)).toEqual(['amount']);
  });

  it('carries the stored fields forward when the account could not be read, in the order amount, accountNumber, destination', () => {
    const payout = { mismatchFields: ['destination', 'accountNumber', 'amount'], disbursedAmount: toDecimal('1.00') };

    expect(comparePayoutRecord(payout, null)).toEqual(['amount', 'accountNumber', 'destination']);
  });

  it('does not report a stored field that is not a payout field', () => {
    expect(comparePayoutRecord({ mismatchFields: ['interest'], disbursedAmount: null }, null)).toEqual([]);
  });
});
