import { RecommendDecision, ReviewReasonCode } from '@whitebank-lending-mvp/core';
import { recommendationFingerprint } from './recommendation-fingerprint';

const APPLICATION = 'a1000000-0000-4000-8000-000000000401';
const request = {
  version: 3,
  decision: RecommendDecision.CounterOffer,
  amount: '120000.00',
  tenorMonths: 36,
  reasonCode: ReviewReasonCode.Affordability,
  note: 'Lower instalment fits his take-home pay.',
} as const;

describe('recommendationFingerprint', () => {
  it('is a SHA-256 hex digest', () => {
    expect(recommendationFingerprint(APPLICATION, request)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('treats "120000" and "120000.00" as the same request', () => {
    expect(recommendationFingerprint(APPLICATION, { ...request, amount: '120000' })).toBe(
      recommendationFingerprint(APPLICATION, request),
    );
  });

  it('ignores spaces around the note and the case of the application id', () => {
    expect(recommendationFingerprint(APPLICATION.toUpperCase(), { ...request, note: `  ${request.note}  ` })).toBe(
      recommendationFingerprint(APPLICATION, request),
    );
  });

  it('reads a note of only spaces as no note', () => {
    const approve = { version: 3, decision: RecommendDecision.Approve } as const;
    expect(recommendationFingerprint(APPLICATION, { ...approve, note: '   ' })).toBe(
      recommendationFingerprint(APPLICATION, approve),
    );
  });

  it('differs for another amount, tenor, decision, reason, note or version', () => {
    const base = recommendationFingerprint(APPLICATION, request);
    expect(recommendationFingerprint(APPLICATION, { ...request, amount: '130000.00' })).not.toBe(base);
    expect(recommendationFingerprint(APPLICATION, { ...request, tenorMonths: 24 })).not.toBe(base);
    expect(recommendationFingerprint(APPLICATION, { ...request, decision: RecommendDecision.Decline })).not.toBe(base);
    expect(recommendationFingerprint(APPLICATION, { ...request, reasonCode: ReviewReasonCode.Policy })).not.toBe(base);
    expect(recommendationFingerprint(APPLICATION, { ...request, note: 'Another note.' })).not.toBe(base);
    expect(recommendationFingerprint(APPLICATION, { ...request, version: 4 })).not.toBe(base);
  });

  it('differs when the same body is sent for another case', () => {
    expect(recommendationFingerprint('a1000000-0000-4000-8000-000000000402', request)).not.toBe(
      recommendationFingerprint(APPLICATION, request),
    );
  });
});
