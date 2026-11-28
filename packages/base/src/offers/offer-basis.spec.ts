import { ApplicationStatus, toDecimal } from '@whitebank-lending-mvp/core';
import { hasTermsToOffer, offerBasisOf } from './offer-basis';

const record = (grade: 'A' | 'C' | null, recommendedTerms: unknown) =>
  ({ grade, evaluation: { recommendedTerms } }) as Parameters<typeof offerBasisOf>[1];

const approve = { id: 'd-2', decision: 'approve', amount: toDecimal('120000.00'), tenorMonths: 36 } as const;
const returned = { id: 'd-1', decision: 'return', amount: null, tenorMonths: null } as const;

describe('offerBasisOf (loan-offer spec: the offer carries the terms the case was approved on)', () => {
  it('offers an auto-approved case the decision\'s recommended terms (F1)', () => {
    const basis = offerBasisOf(
      ApplicationStatus.AutoApproved,
      record('A', { amount: '150000.00', tenorMonths: 24, note: null }),
      [],
    );

    expect(basis).toMatchObject({ basis: 'recommended_terms', approvalDecisionId: null, tenorMonths: 24, grade: 'A' });
    expect(basis.amount.toFixed(2)).toBe('150000.00');
  });

  it('offers an approved case the approve row\'s terms, with the grade of the decision record (F2)', () => {
    const basis = offerBasisOf(ApplicationStatus.Approved, record('C', null), [returned, approve]);

    expect(basis).toMatchObject({ basis: 'approved_terms', approvalDecisionId: 'd-2', tenorMonths: 36, grade: 'C' });
    expect(basis.amount.toFixed(2)).toBe('120000.00');
  });

  it('refuses an auto-approved case whose decision recommended no amount', () => {
    expect(() =>
      offerBasisOf(ApplicationStatus.AutoApproved, record('A', { amount: null, tenorMonths: 24, note: 'x' }), []),
    ).toThrow('This case has no amount to offer. Nothing was prepared.');
  });

  it('refuses a case without a grade', () => {
    expect(() => offerBasisOf(ApplicationStatus.AutoApproved, record(null, null), [])).toThrow(
      'This case has no amount to offer. Nothing was prepared.',
    );
  });

  it.each([
    ApplicationStatus.Referred,
    ApplicationStatus.Recommended,
    ApplicationStatus.Declined,
    ApplicationStatus.OfferAccepted,
    ApplicationStatus.Draft,
  ])('refuses a %s case with the spec\'s wording', (status) => {
    expect(() => offerBasisOf(status, record('A', { amount: '1.00', tenorMonths: 6, note: null }), [approve])).toThrow(
      'An offer can be prepared only for an approved or auto-approved case.',
    );
  });

  it('treats an approved case without an approve row as a defect, not a user error', () => {
    expect(() => offerBasisOf(ApplicationStatus.Approved, record('C', null), [returned])).toThrow(
      'An approved case has no approver decision with terms',
    );
  });
});

describe('hasTermsToOffer (the one answer behind the prepare-offer action and the offer basis)', () => {
  it('is true for an auto-approved case with a grade and a recommended amount', () => {
    expect(hasTermsToOffer(ApplicationStatus.AutoApproved, record('A', { amount: '150000.00', tenorMonths: 24, note: null }))).toBe(true);
  });

  it('is false for an auto-approved case whose decision recommended no amount, or recommended nothing', () => {
    expect(hasTermsToOffer(ApplicationStatus.AutoApproved, record('A', { amount: null, tenorMonths: 24, note: 'x' }))).toBe(false);
    expect(hasTermsToOffer(ApplicationStatus.AutoApproved, record('A', null))).toBe(false);
  });

  it('is false for a case without a grade, whatever its status', () => {
    expect(hasTermsToOffer(ApplicationStatus.AutoApproved, record(null, { amount: '1.00', tenorMonths: 6, note: null }))).toBe(false);
    expect(hasTermsToOffer(ApplicationStatus.Approved, record(null, null))).toBe(false);
  });

  it('is true for an approved case with a grade, whose terms come from the approver row', () => {
    expect(hasTermsToOffer(ApplicationStatus.Approved, record('C', null))).toBe(true);
  });

  it('agrees with offerBasisOf: the case it refuses for no terms is the case it says has none', () => {
    const noAmount = record('A', { amount: null, tenorMonths: 24, note: 'x' });

    expect(hasTermsToOffer(ApplicationStatus.AutoApproved, noAmount)).toBe(false);
    expect(() => offerBasisOf(ApplicationStatus.AutoApproved, noAmount, [])).toThrow('This case has no amount to offer.');
  });
});
