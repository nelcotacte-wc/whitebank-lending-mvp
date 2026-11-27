import { ConsentType, type SubmitApplicationRequest } from '@whitebank-lending-mvp/core';
import { submissionFingerprint } from './submission-fingerprint';

const request: SubmitApplicationRequest = {
  applicantId: 'a1000000-0000-4000-8000-000000000301',
  amount: '150000.00',
  tenorMonths: 24,
  declaredMonthlyIncome: '85000.00',
  verifiedMonthlyIncome: '85000.00',
  consents: [ConsentType.CreditBureauCheck, ConsentType.DataProcessing, ConsentType.TermsAndConditions],
};

describe('submissionFingerprint', () => {
  it('is a SHA-256 hex digest', () => {
    expect(submissionFingerprint(request)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is the same for the same body, whatever the field or consent order', () => {
    const reordered: SubmitApplicationRequest = {
      consents: [ConsentType.TermsAndConditions, ConsentType.CreditBureauCheck, ConsentType.DataProcessing],
      verifiedMonthlyIncome: '85000.00',
      declaredMonthlyIncome: '85000.00',
      tenorMonths: 24,
      amount: '150000.00',
      applicantId: request.applicantId,
    };
    expect(submissionFingerprint(reordered)).toBe(submissionFingerprint(request));
  });

  it('treats "150000", "150000.0" and "150000.00" as one amount', () => {
    const expected = submissionFingerprint(request);
    expect(submissionFingerprint({ ...request, amount: '150000' })).toBe(expected);
    expect(submissionFingerprint({ ...request, amount: '150000.0' })).toBe(expected);
  });

  it.each([
    ['amount', { amount: '160000.00' }],
    ['tenor', { tenorMonths: 36 }],
    ['declared income', { declaredMonthlyIncome: '85000.01' }],
    ['verified income', { verifiedMonthlyIncome: '84999.99' }],
    ['applicant', { applicantId: 'a1000000-0000-4000-8000-000000000302' }],
    ['consents', { consents: [ConsentType.DataProcessing] }],
  ] as const)('differs when the %s differs', (_name, change) => {
    expect(submissionFingerprint({ ...request, ...change })).not.toBe(submissionFingerprint(request));
  });
});
