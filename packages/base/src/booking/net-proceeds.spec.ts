import type { LoanAccount } from '@whitebank-lending-mvp/contracts';
import { toDecimal } from '@whitebank-lending-mvp/core';
import { netProceeds, offerNetProceeds } from './net-proceeds';

function accountOf(principal: string, processingFee: string): LoanAccount {
  return {
    simulated: true,
    provider: 'Simulated core banking',
    reference: 'SIM-LA-000001',
    accountNumber: 'SIM-LA-000001',
    externalReference: 'booking-key',
    borrowerReference: 'borrower',
    principal,
    tenorMonths: 12,
    monthlyAddOnRatePercent: '1.6',
    processingFeeRatePercent: '2',
    interest: '0.00',
    totalOfPayments: principal,
    processingFee,
    valueDate: '2026-11-28',
    maturityDate: '2027-11-28',
    createdAt: '2026-11-28T00:00:00.000Z',
    schedule: [],
  };
}

describe('netProceeds (ADR-003 R1: principal minus the processing fee)', () => {
  it('F1: 150000.00 less 3000.00 is 147000.00', () => {
    expect(netProceeds(accountOf('150000.00', '3000.00'))).toEqual({ netAmount: '147000.00', processingFee: '3000.00' });
  });

  it('F2: 120000.00 less 2400.00 is 117600.00', () => {
    expect(netProceeds(accountOf('120000.00', '2400.00'))).toEqual({ netAmount: '117600.00', processingFee: '2400.00' });
  });

  it('reads the account by value: strings with fewer places give the same 2-decimal result', () => {
    expect(netProceeds(accountOf('120000', '2400.0'))).toEqual({ netAmount: '117600.00', processingFee: '2400.00' });
  });

  it('is exact where floating point is not: 0.3 less 0.1 is 0.20', () => {
    expect(netProceeds(accountOf('0.30', '0.10'))).toEqual({ netAmount: '0.20', processingFee: '0.10' });
  });

  it('keeps the centavos of an odd fee', () => {
    expect(netProceeds(accountOf('100000.00', '1999.99'))).toEqual({ netAmount: '98000.01', processingFee: '1999.99' });
  });

  it('refuses a value that is not a decimal string rather than computing on it', () => {
    expect(() => netProceeds(accountOf('abc', '1.00'))).toThrow();
  });
});

describe('offerNetProceeds (the same arithmetic, from the accepted offer)', () => {
  it('F1: 150000.00 less 3000.00 is 147000.00', () => {
    expect(offerNetProceeds({ amount: toDecimal('150000.00'), processingFee: toDecimal('3000.00') })).toEqual({ netAmount: '147000.00', processingFee: '3000.00' });
  });

  it('F2: 120000.00 less 2400.00 is 117600.00', () => {
    expect(offerNetProceeds({ amount: toDecimal('120000.00'), processingFee: toDecimal('2400.00') })).toEqual({ netAmount: '117600.00', processingFee: '2400.00' });
  });

  it('gives what the payout gives for the same figures', () => {
    expect(offerNetProceeds({ amount: '120000', processingFee: '2400.0' })).toEqual(netProceeds(accountOf('120000.00', '2400.00')));
  });
});
