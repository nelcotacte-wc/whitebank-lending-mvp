import { RecommendDecision, toDecimal } from '@whitebank-lending-mvp/core';
import type { AuthorityLimits } from './authority';
import { toViewerAuthority } from './viewer-authority';

const KYC_OK = { status: 'available', result: { identityVerified: true, sanctionsMatch: null } };
const record = { kind: 'automated', outcome: 'REFERRED', grade: 'B', serviceResults: { creditBureau: { status: 'available', result: {} }, kycAml: KYC_OK } } as const;
const BEN: AuthorityLimits = { maxAmount: toDecimal('250000.00'), grades: ['C', 'B', 'A'] };

const counterOffer = (amount: string) => ({
  decision: RecommendDecision.CounterOffer,
  recommenderId: 'u-paolo',
  amount: toDecimal(amount),
});

describe('toViewerAuthority (credit-approval: the case page gives the approver what they need)', () => {
  it('shows the authority and that it covers a case within it', () => {
    expect(toViewerAuthority(BEN, counterOffer('120000.00'), record)).toEqual({
      maxAmount: '250000.00',
      grades: ['A', 'B', 'C'],
      covers: true,
      reason: null,
    });
  });

  it('says why an amount above the limit is not covered, as the page words it', () => {
    expect(toViewerAuthority(BEN, counterOffer('480000.00'), record)).toEqual({
      maxAmount: '250000.00',
      grades: ['A', 'B', 'C'],
      covers: false,
      reason: '₱480,000.00 is above your approval authority of ₱250,000.00.',
    });
  });

  it('covers a case exactly on the limit', () => {
    expect(toViewerAuthority(BEN, counterOffer('250000.00'), record).covers).toBe(true);
  });

  it('shows no limit, no grades and the no-authority reason for an approver with none recorded', () => {
    expect(toViewerAuthority(null, counterOffer('120000.00'), record)).toEqual({
      maxAmount: null,
      grades: [],
      covers: false,
      reason: 'You have no approval authority recorded.',
    });
  });

  it('gives the decline reason when the recommendation is a decline', () => {
    const view = toViewerAuthority(BEN, { decision: RecommendDecision.Decline, recommenderId: 'u-paolo', amount: null }, record);

    expect(view.covers).toBe(false);
    expect(view.reason).toBe('The loan officer recommended a decline. Return the case to change the recommendation, or decline it.');
  });

  it('gives the approvability reason when the case has no grade', () => {
    const view = toViewerAuthority(BEN, counterOffer('120000.00'), { ...record, grade: null });

    expect(view.covers).toBe(false);
    expect(view.reason).toContain('no risk grade');
  });

  it('covers nothing and gives no reason when there is no recommendation to check', () => {
    expect(toViewerAuthority(BEN, null, record)).toEqual({
      maxAmount: '250000.00',
      grades: ['A', 'B', 'C'],
      covers: false,
      reason: null,
    });
  });
});
