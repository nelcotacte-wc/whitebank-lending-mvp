import type { LoanAccount, ScheduleLine } from '@whitebank-lending-mvp/contracts';
import { toDecimal } from '@whitebank-lending-mvp/core';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import { Offer } from '../offers/offer.entity';
import type { ApprovalDecision } from '../referral-review/approval-decision.entity';
import type { BookingAttempt } from './booking-attempt.entity';
import { toAvailableLoanAccount, toUnavailableLoanAccount } from './booking-view';
import { termsBehindOffer, toRecordsAgreeView } from './records-agree';

// F2: 120000.00 over 12 months at 1.6% a month add-on, 2% fee. Net payout 117600.00.
const TENOR = 12;

function lines(): ScheduleLine[] {
  return Array.from({ length: TENOR }, (_unused, index) => ({
    instalmentNumber: index + 1,
    dueDate: `2027-${String(index + 1).padStart(2, '0')}-28`,
    instalment: '11920.00',
    principalPart: '10000.00',
    interestPart: '1920.00',
  }));
}

function offer(overrides: Partial<Offer> = {}): Offer {
  return Object.assign(new Offer(), {
    basis: 'approved_terms',
    approvalDecisionId: 'd-1',
    amount: toDecimal('120000.00'),
    tenorMonths: TENOR,
    monthlyAddOnRate: toDecimal('1.6000'),
    processingFeeRate: toDecimal('2.0000'),
    interest: toDecimal('23040.00'),
    totalOfPayments: toDecimal('143040.00'),
    processingFee: toDecimal('2400.00'),
    schedule: lines(),
    ...overrides,
  });
}

function account(overrides: Partial<LoanAccount> = {}): LoanAccount {
  return {
    simulated: true,
    provider: 'Simulated core banking',
    reference: 'SIM-LA-000001',
    accountNumber: 'SIM-LA-000001',
    externalReference: 'key',
    borrowerReference: 'borrower',
    principal: '120000.00',
    tenorMonths: TENOR,
    monthlyAddOnRatePercent: '1.6',
    processingFeeRatePercent: '2',
    interest: '23040.00',
    totalOfPayments: '143040.00',
    processingFee: '2400.00',
    valueDate: '2026-12-15',
    maturityDate: '2027-12-15',
    createdAt: '2026-12-15T00:00:00.000Z',
    schedule: lines(),
    ...overrides,
  };
}

function payout(sequence: number, outcome: string, extra: object = {}): BookingAttempt {
  return { sequence, kind: 'disburse', outcome, mismatchFields: null, disbursedAmount: null, ...extra } as unknown as BookingAttempt;
}

const BOOK = { sequence: 1, kind: 'book', outcome: 'succeeded', mismatchFields: null, disbursedAmount: null } as unknown as BookingAttempt;
const TERMS = { amount: '120000.00', tenorMonths: TENOR };
const AGREES = { agrees: true, differingFields: [], text: 'Agrees' };

describe('toRecordsAgreeView (loan-disbursement: The case page shows whether the records agree)', () => {
  it('F1/F2: shows all three comparisons agreeing for a disbursed case', () => {
    const view = toRecordsAgreeView({
      offer: offer(),
      terms: TERMS,
      attempts: [BOOK, payout(2, 'succeeded', { disbursedAmount: toDecimal('117600.00') })],
      loanAccount: toAvailableLoanAccount(account()),
    });

    expect(view).toEqual({ decisionAndOffer: AGREES, offerAndLoanAccount: AGREES, payoutAndLoanAccount: AGREES });
  });

  it('payout that differs: reads "Differs: amount" for the payout and "Agrees" for the other two', () => {
    const view = toRecordsAgreeView({
      offer: offer(),
      terms: TERMS,
      attempts: [BOOK, payout(2, 'mismatch', { mismatchFields: ['amount'], disbursedAmount: toDecimal('117600.01') })],
      loanAccount: toAvailableLoanAccount(account()),
    });

    expect(view.payoutAndLoanAccount).toEqual({ agrees: false, differingFields: ['amount'], text: 'Differs: amount' });
    expect(view.decisionAndOffer).toEqual(AGREES);
    expect(view.offerAndLoanAccount).toEqual(AGREES);
  });

  it('dates are not compared: another value date and other due dates still agree', () => {
    const shifted = lines().map((line) => ({ ...line, dueDate: '2030-01-01' }));
    const view = toRecordsAgreeView({
      offer: offer(),
      terms: TERMS,
      attempts: [BOOK],
      loanAccount: toAvailableLoanAccount(account({ valueDate: '2026-12-15', maturityDate: '2031-01-01', schedule: shifted })),
    });

    expect(view.offerAndLoanAccount).toEqual(AGREES);
  });

  it('covers every schedule line: a differing last instalment is named by its number and part', () => {
    const changed = lines().map((line, index) => (index === TENOR - 1 ? { ...line, principalPart: '10000.01' } : line));
    const view = toRecordsAgreeView({ offer: offer(), terms: TERMS, attempts: [BOOK], loanAccount: toAvailableLoanAccount(account({ schedule: changed })) });

    expect(view.offerAndLoanAccount).toEqual({
      agrees: false,
      differingFields: ['schedule.12.principalPart'],
      text: 'Differs: instalment 12, principal part',
    });
  });

  it('shows the figures that differ between the offer and the account', () => {
    const view = toRecordsAgreeView({ offer: offer(), terms: TERMS, attempts: [BOOK], loanAccount: toAvailableLoanAccount(account({ interest: '23040.01' })) });

    expect(view.offerAndLoanAccount?.text).toBe('Differs: interest');
  });

  it('shows the decision and offer comparison by amount and tenor', () => {
    const view = toRecordsAgreeView({ offer: offer(), terms: { amount: '100000.00', tenorMonths: 24 }, attempts: [BOOK], loanAccount: null });

    expect(view.decisionAndOffer).toEqual({ agrees: false, differingFields: ['amount', 'tenorMonths'], text: 'Differs: amount, tenor' });
  });

  it('is null for offer and account while the core cannot be read, and the other comparisons still stand', () => {
    const view = toRecordsAgreeView({
      offer: offer(),
      terms: TERMS,
      attempts: [BOOK, payout(2, 'succeeded', { disbursedAmount: toDecimal('117600.00') })],
      loanAccount: toUnavailableLoanAccount('outage', 'SIM-LA-000001'),
    });

    expect(view.offerAndLoanAccount).toBeNull();
    expect(view.decisionAndOffer).toEqual(AGREES);
    expect(view.payoutAndLoanAccount).toEqual(AGREES);
  });

  it.each([
    ['no payout attempt', []],
    ['only an unavailable payout attempt', [payout(2, 'unavailable')]],
    ['only a refused payout attempt', [payout(2, 'rejected')]],
  ])('is null for payout and account with %s', (_name, payouts) => {
    const view = toRecordsAgreeView({ offer: offer(), terms: TERMS, attempts: [BOOK, ...payouts], loanAccount: toAvailableLoanAccount(account()) });

    expect(view.payoutAndLoanAccount).toBeNull();
  });
});

describe('termsBehindOffer', () => {
  const decision = (amount: string | null) => ({ evaluation: { recommendedTerms: { amount, tenorMonths: 24, note: null } } }) as unknown as DecisionRecord;
  const approval = (overrides: object = {}) =>
    ({ id: 'd-1', decision: 'approve', amount: toDecimal('120000.00'), tenorMonths: 36, ...overrides }) as unknown as ApprovalDecision;

  it('is the decision record\'s recommended terms for a recommended-terms offer', () => {
    expect(termsBehindOffer({ basis: 'recommended_terms', approvalDecisionId: null }, decision('150000.00'), [])).toEqual({ amount: '150000.00', tenorMonths: 24 });
  });

  it('is the amount and tenor of the approve row the offer names, not another approver row', () => {
    const other = approval({ id: 'd-2', amount: toDecimal('90000.00'), tenorMonths: 12 });

    const terms = termsBehindOffer({ basis: 'approved_terms', approvalDecisionId: 'd-1' }, decision(null), [other, approval()]);

    expect(terms.tenorMonths).toBe(36);
    expect(toDecimal(String(terms.amount)).toFixed(2)).toBe('120000.00');
  });

  it('is a defect, not a user error, when the records hold no such terms', () => {
    expect(() => termsBehindOffer({ basis: 'recommended_terms', approvalDecisionId: null }, decision(null), [])).toThrow(Error);
    expect(() => termsBehindOffer({ basis: 'approved_terms', approvalDecisionId: 'missing' }, decision(null), [approval()])).toThrow(Error);
  });
});
