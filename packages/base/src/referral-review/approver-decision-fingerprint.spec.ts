import { ApproverDecisionKind, ReviewReasonCode } from '@whitebank-lending-mvp/core';
import { approverDecisionFingerprint } from './approver-decision-fingerprint';

const APPLICATION = 'a1000000-0000-4000-8000-000000000401';
const request = {
  version: 4,
  decision: ApproverDecisionKind.Decline,
  reasonCode: ReviewReasonCode.Affordability,
  note: 'Repayment is too heavy.',
} as const;

describe('approverDecisionFingerprint', () => {
  it('is a SHA-256 hex digest', () => {
    expect(approverDecisionFingerprint(APPLICATION, request)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('ignores spaces around the note and the case of the application id', () => {
    expect(approverDecisionFingerprint(APPLICATION.toUpperCase(), { ...request, note: `  ${request.note} ` })).toBe(
      approverDecisionFingerprint(APPLICATION, request),
    );
  });

  it('reads a note of only spaces as no note', () => {
    const approve = { version: 4, decision: ApproverDecisionKind.Approve } as const;
    expect(approverDecisionFingerprint(APPLICATION, { ...approve, note: '   ' })).toBe(
      approverDecisionFingerprint(APPLICATION, approve),
    );
  });

  it('differs for another decision, reason, note or version (the same key with a decline after an approve is another request)', () => {
    const base = approverDecisionFingerprint(APPLICATION, request);
    expect(approverDecisionFingerprint(APPLICATION, { ...request, decision: ApproverDecisionKind.Return })).not.toBe(base);
    expect(approverDecisionFingerprint(APPLICATION, { ...request, reasonCode: ReviewReasonCode.Policy })).not.toBe(base);
    expect(approverDecisionFingerprint(APPLICATION, { ...request, note: 'Another note.' })).not.toBe(base);
    expect(approverDecisionFingerprint(APPLICATION, { ...request, version: 5 })).not.toBe(base);
  });

  it('differs when the same body is sent for another case', () => {
    expect(approverDecisionFingerprint('a1000000-0000-4000-8000-000000000402', request)).not.toBe(
      approverDecisionFingerprint(APPLICATION, request),
    );
  });
});
