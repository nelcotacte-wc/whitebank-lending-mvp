import { RecommendDecision, ReviewReasonCode } from '@whitebank-lending-mvp/core';
import { recommendationReason } from './recommendation-reason';

describe('recommendationReason', () => {
  it('names a counter-offer, its terms, the reason and the note', () => {
    expect(
      recommendationReason({
        decision: RecommendDecision.CounterOffer,
        amount: '120000.00',
        tenorMonths: 36,
        reasonCode: ReviewReasonCode.Affordability,
        note: 'Lower instalment fits his take-home pay.',
      }),
    ).toBe(
      'Recommended a counter-offer of ₱120,000.00 over 36 months. Reason: Affordability (RVW_AFFORDABILITY). Note: Lower instalment fits his take-home pay.',
    );
  });

  it('names an approval of the recommended terms, with no reason when none was given', () => {
    expect(
      recommendationReason({
        decision: RecommendDecision.Approve,
        amount: '480000.00',
        tenorMonths: 36,
        reasonCode: null,
        note: null,
      }),
    ).toBe('Recommended approval of ₱480,000.00 over 36 months, as the automated decision recommends.');
  });

  it('names a decline with its reason and note', () => {
    expect(
      recommendationReason({
        decision: RecommendDecision.Decline,
        amount: null,
        tenorMonths: null,
        reasonCode: ReviewReasonCode.Policy,
        note: 'Outside policy.',
      }),
    ).toBe('Recommended a decline. Reason: Lending policy (RVW_POLICY). Note: Outside policy.');
  });
});
