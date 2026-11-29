import {
  ApproverDecisionKind,
  ProblemCode,
  RecommendDecision,
  REVIEW_MESSAGES,
  ReviewReasonCode,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import { checkApproverDecision, type DecisionBasis, validateApproverDecision } from './approver-decision-rules';

const PAOLO = 'u-paolo';
const BEN = 'u-ben';

const KYC_OK = { status: 'available', result: { identityVerified: true, sanctionsMatch: null } };
const BUREAU_OK = { status: 'available', result: {} };

function basis(overrides: Partial<DecisionBasis['recommendation']> = {}, authority: DecisionBasis['authority'] = null): DecisionBasis {
  return {
    recommendation: {
      decision: RecommendDecision.CounterOffer,
      recommenderId: PAOLO,
      amount: toDecimal('120000.00'),
      ...overrides,
    },
    record: { kind: 'automated', outcome: 'REFERRED', grade: 'C', serviceResults: { creditBureau: BUREAU_OK, kycAml: KYC_OK } },
    authority,
  };
}

const BEN_AUTHORITY = { maxAmount: toDecimal('250000.00'), grades: ['A', 'B', 'C'] } as const;

function problem(action: () => void): { code: string; detail: string } {
  try {
    action();
  } catch (error) {
    const { code, message } = error as { code: string; message: string };
    return { code, detail: message };
  }
  throw new Error('Expected the check to refuse');
}

describe('validateApproverDecision (credit-approval: decline and return reasons)', () => {
  it('accepts an approval with no reason code and no note, and with a note', () => {
    expect(validateApproverDecision({ decision: ApproverDecisionKind.Approve })).toEqual([]);
    expect(validateApproverDecision({ decision: ApproverDecisionKind.Approve, note: 'Within policy.' })).toEqual([]);
  });

  it('refuses a decline with a reason code and no note, with a field error for "note"', () => {
    expect(
      validateApproverDecision({ decision: ApproverDecisionKind.Decline, reasonCode: ReviewReasonCode.Affordability }),
    ).toEqual([{ field: 'note', message: REVIEW_MESSAGES.noteRequired }]);
  });

  it('refuses a decline with a note of only spaces, and one with no reason code', () => {
    expect(
      validateApproverDecision({ decision: ApproverDecisionKind.Decline, reasonCode: ReviewReasonCode.Policy, note: '   ' }),
    ).toEqual([{ field: 'note', message: REVIEW_MESSAGES.noteRequired }]);
    expect(validateApproverDecision({ decision: ApproverDecisionKind.Decline, note: 'Too high.' })).toEqual([
      { field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeRequired },
    ]);
  });

  it('accepts a decline with a reason code and a note', () => {
    expect(
      validateApproverDecision({
        decision: ApproverDecisionKind.Decline,
        reasonCode: ReviewReasonCode.Affordability,
        note: 'Repayment is too heavy.',
      }),
    ).toEqual([]);
  });

  it('refuses a return with no note, and accepts one with a note', () => {
    expect(validateApproverDecision({ decision: ApproverDecisionKind.Return })).toEqual([
      { field: 'note', message: REVIEW_MESSAGES.noteRequired },
    ]);
    expect(validateApproverDecision({ decision: ApproverDecisionKind.Return, note: 'Check whether 24 months works.' })).toEqual([]);
  });

  it('refuses a reason code on an approval or a return', () => {
    expect(validateApproverDecision({ decision: ApproverDecisionKind.Approve, reasonCode: ReviewReasonCode.Other })).toEqual([
      { field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeOnlyForDecline },
    ]);
    expect(
      validateApproverDecision({ decision: ApproverDecisionKind.Return, reasonCode: ReviewReasonCode.Other, note: 'x' }),
    ).toEqual([{ field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeOnlyForDecline }]);
  });

  it('refuses a note of more than 1000 characters and accepts exactly 1000', () => {
    expect(validateApproverDecision({ decision: ApproverDecisionKind.Return, note: 'a'.repeat(1000) })).toEqual([]);
    expect(validateApproverDecision({ decision: ApproverDecisionKind.Return, note: 'a'.repeat(1001) })).toEqual([
      { field: 'note', message: REVIEW_MESSAGES.noteTooLong },
    ]);
  });
});

describe('checkApproverDecision (credit-approval: order of checks after status and version)', () => {
  it('lets another approver whose authority covers the case approve', () => {
    expect(() => checkApproverDecision(ApproverDecisionKind.Approve, basis({}, BEN_AUTHORITY), BEN)).not.toThrow();
  });

  it.each([ApproverDecisionKind.Approve, ApproverDecisionKind.Decline, ApproverDecisionKind.Return])(
    'refuses the recommender deciding their own recommendation (%s) with SELF_APPROVAL_NOT_ALLOWED',
    (kind) => {
      expect(problem(() => checkApproverDecision(kind, basis({}, BEN_AUTHORITY), PAOLO))).toEqual({
        code: ProblemCode.SelfApprovalNotAllowed,
        detail: 'You made this recommendation, so another approver must decide it.',
      });
    },
  );

  it('answers self-approval before authority, so a recommender with no authority gets the true reason', () => {
    expect(problem(() => checkApproverDecision(ApproverDecisionKind.Approve, basis({}, null), PAOLO)).code).toBe(
      ProblemCode.SelfApprovalNotAllowed,
    );
  });

  it('refuses approving a recommendation to decline with the spec wording', () => {
    expect(
      problem(() =>
        checkApproverDecision(
          ApproverDecisionKind.Approve,
          basis({ decision: RecommendDecision.Decline, amount: null }, BEN_AUTHORITY),
          BEN,
        ),
      ),
    ).toEqual({
      code: ProblemCode.NotApprovable,
      detail: 'The loan officer recommended a decline. Return the case to change the recommendation, or decline it.',
    });
  });

  it('lets an approver decline or return a recommendation to decline, and one outside their authority', () => {
    const declineRec = basis({ decision: RecommendDecision.Decline, amount: null }, null);
    expect(() => checkApproverDecision(ApproverDecisionKind.Decline, declineRec, BEN)).not.toThrow();
    expect(() => checkApproverDecision(ApproverDecisionKind.Return, declineRec, BEN)).not.toThrow();
    const huge = basis({ amount: toDecimal('480000.00') }, BEN_AUTHORITY);
    expect(() => checkApproverDecision(ApproverDecisionKind.Decline, huge, BEN)).not.toThrow();
    expect(() => checkApproverDecision(ApproverDecisionKind.Return, huge, BEN)).not.toThrow();
  });

  it('refuses approving a case that is no longer approvable (no grade)', () => {
    const noGrade: DecisionBasis = { ...basis({}, BEN_AUTHORITY), record: { kind: 'automated', outcome: 'REFERRED', grade: null, serviceResults: { creditBureau: {}, kycAml: KYC_OK } } };

    expect(problem(() => checkApproverDecision(ApproverDecisionKind.Approve, noGrade, BEN)).code).toBe(ProblemCode.NotApprovable);
  });

  it('refuses an amount above the limit with the spec wording, and accepts it on the limit', () => {
    expect(
      problem(() => checkApproverDecision(ApproverDecisionKind.Approve, basis({ amount: toDecimal('480000.00') }, BEN_AUTHORITY), BEN)),
    ).toEqual({
      code: ProblemCode.AuthorityExceeded,
      detail:
        '₱480,000.00 is above your approval authority of ₱250,000.00. An approver with a higher authority must decide this case.',
    });
    expect(() =>
      checkApproverDecision(ApproverDecisionKind.Approve, basis({ amount: toDecimal('250000.00') }, BEN_AUTHORITY), BEN),
    ).not.toThrow();
  });

  it('refuses an approver with no authority recorded', () => {
    expect(problem(() => checkApproverDecision(ApproverDecisionKind.Approve, basis({}, null), BEN))).toEqual({
      code: ProblemCode.AuthorityExceeded,
      detail: 'You have no approval authority recorded.',
    });
  });

  it('refuses a grade outside the approver\'s grades', () => {
    const abOnly = { maxAmount: toDecimal('1000000.00'), grades: ['A', 'B'] } as const;

    const refused = problem(() => checkApproverDecision(ApproverDecisionKind.Approve, basis({}, abOnly), BEN));

    expect(refused.code).toBe(ProblemCode.AuthorityExceeded);
    expect(refused.detail).toContain('Grade C is outside your approval grades (A, B)');
  });
});
