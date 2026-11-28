import { ApproverDecisionKind, ReviewReasonCode } from '@whitebank-lending-mvp/core';
import { approverDecisionReason, type ApproverDecisionSummary } from './approver-decision-reason';

const none = {
  amount: null,
  tenorMonths: null,
  grade: null,
  authorityMaxAmount: null,
  authorityGrades: null,
  reasonCode: null,
  note: null,
} as const;

const approval: ApproverDecisionSummary = {
  decision: ApproverDecisionKind.Approve,
  amount: '120000.00',
  tenorMonths: 36,
  grade: 'C',
  authorityMaxAmount: '1000000.00',
  authorityGrades: ['C', 'A', 'B'],
  reasonCode: null,
  note: null,
};

describe('approverDecisionReason (history reasons in staff words)', () => {
  it('describes an approval with its terms, grade and the authority applied', () => {
    expect(approverDecisionReason(approval)).toBe(
      'Approved ₱120,000.00 over 36 months, grade C, within authority ₱1,000,000.00 (A, B, C).',
    );
  });

  it('appends the note of an approval', () => {
    expect(approverDecisionReason({ ...approval, note: 'Within policy.' })).toBe(
      'Approved ₱120,000.00 over 36 months, grade C, within authority ₱1,000,000.00 (A, B, C). Note: Within policy.',
    );
  });

  it('describes a decline with its reason and note', () => {
    expect(
      approverDecisionReason({
        ...none,
        decision: ApproverDecisionKind.Decline,
        reasonCode: ReviewReasonCode.Affordability,
        note: 'Repayment is too heavy.',
      }),
    ).toBe('Declined. Reason: Affordability (RVW_AFFORDABILITY). Note: Repayment is too heavy.');
  });

  it('describes a return with its note', () => {
    expect(
      approverDecisionReason({ ...none, decision: ApproverDecisionKind.Return, note: 'Check whether 24 months works.' }),
    ).toBe('Returned to the loan officer for review. Note: Check whether 24 months works.');
  });

  it('refuses to describe an approval without its terms', () => {
    expect(() => approverDecisionReason({ ...approval, amount: null })).toThrow();
  });
});
