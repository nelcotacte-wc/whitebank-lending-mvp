import {
  INPUT_MESSAGES,
  NOT_APPROVABLE_TEXT,
  NotApprovableReason,
  RecommendDecision,
  REVIEW_MESSAGES,
  ReviewReasonCode,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import {
  approvabilityOf,
  recommendedTermsOf,
  type RecommendationContext,
  type RecommendationInput,
  trimmedNote,
  validateRecommendation,
} from './approvability';

const KYC_OK = {
  status: 'available',
  result: { simulated: true, provider: 'Simulated KYC/AML Service', identityVerified: true, sanctionsMatch: null },
};
const KYC_UNVERIFIED = { status: 'available', result: { ...KYC_OK.result, identityVerified: false } };
const DOWN = { status: 'unavailable', cause: 'outage', simulated: true, provider: 'Simulated', at: '2026-11-28T01:00:00.000Z' };
const BUREAU_OK = { status: 'available', result: { simulated: true } };

function record(
  grade: 'A' | 'B' | 'C' | 'D' | null,
  creditBureau: unknown,
  kycAml: unknown,
  parts: Partial<Parameters<typeof approvabilityOf>[0]> = {},
): Parameters<typeof approvabilityOf>[0] {
  return { kind: 'automated', outcome: 'REFERRED', grade, serviceResults: { creditBureau, kycAml }, ...parts };
}

const RECHECK_DECLINED = { kind: 'recheck', outcome: 'AUTO_DECLINED' } as const;

describe('approvabilityOf (referral-recommendation: only a priced and screened case)', () => {
  it('is approvable with a grade, a screening that ran and a verified identity', () => {
    expect(approvabilityOf(record('B', BUREAU_OK, KYC_OK))).toEqual({ approvable: true });
  });

  it('is not approvable with no grade, because the bureau was unavailable', () => {
    expect(approvabilityOf(record(null, DOWN, KYC_OK))).toEqual({
      approvable: false,
      reason: NotApprovableReason.NoGrade,
      detail:
        "This case has no risk grade because the credit bureau was unavailable, so it can't be priced or approved yet. Re-check the credit bureau once it is back, or recommend a decline.",
    });
  });

  it('is not approvable when KYC/AML was unavailable, in the spec wording', () => {
    expect(approvabilityOf(record('A', BUREAU_OK, DOWN))).toMatchObject({
      detail:
        "The sanctions screening did not run because the KYC/AML service was unavailable, so this case can't be approved yet. Re-check KYC/AML once it is back, or recommend a decline.",
    });
  });

  it('is not approvable after a re-check that found a decline, and says so before "no grade" (a knockout leaves no grade)', () => {
    expect(approvabilityOf(record(null, BUREAU_OK, KYC_OK, RECHECK_DECLINED))).toEqual({
      approvable: false,
      reason: NotApprovableReason.RecheckDeclined,
      detail:
        "The re-check found a reason to decline this case, so it can't be approved. Recommend a decline.",
    });
  });

  it('puts a declining re-check before every other check, even with a grade and a verified identity', () => {
    expect(approvabilityOf(record('D', BUREAU_OK, KYC_OK, RECHECK_DECLINED))).toMatchObject({
      reason: NotApprovableReason.RecheckDeclined,
    });
    expect(approvabilityOf(record(null, DOWN, DOWN, RECHECK_DECLINED))).toMatchObject({
      reason: NotApprovableReason.RecheckDeclined,
    });
  });

  it('does not treat an automated decline as a re-check decline', () => {
    expect(approvabilityOf(record(null, BUREAU_OK, KYC_OK, { outcome: 'AUTO_DECLINED' }))).toMatchObject({
      reason: NotApprovableReason.NoGrade,
    });
  });

  it('is approvable after a re-check that scored the case and left it referred', () => {
    expect(approvabilityOf(record('A', BUREAU_OK, KYC_OK, { kind: 'recheck', outcome: 'AUTO_APPROVED' }))).toEqual({ approvable: true });
  });

  it('says "no grade" first when both services were down, since that is the real blocker', () => {
    expect(approvabilityOf(record(null, DOWN, DOWN))).toMatchObject({ reason: NotApprovableReason.NoGrade });
  });

  it('is not approvable when KYC/AML was unavailable, even with a grade', () => {
    expect(approvabilityOf(record('A', BUREAU_OK, DOWN))).toEqual({
      approvable: false,
      reason: NotApprovableReason.ScreeningNotRun,
      detail: NOT_APPROVABLE_TEXT.screening_not_run,
    });
  });

  it('is not approvable when the identity was not verified', () => {
    expect(approvabilityOf(record('C', BUREAU_OK, KYC_UNVERIFIED))).toEqual({
      approvable: false,
      reason: NotApprovableReason.IdentityNotVerified,
      detail: NOT_APPROVABLE_TEXT.identity_not_verified,
    });
  });
});

describe('recommendedTermsOf', () => {
  it('reads the terms the decision stored', () => {
    const terms = { amount: '160000.00', tenorMonths: 24, note: null };
    expect(recommendedTermsOf({ evaluation: { recommendedTerms: terms } })).toEqual(terms);
  });

  it('is null when the decision stored none', () => {
    expect(recommendedTermsOf({ evaluation: { recommendedTerms: null } })).toBeNull();
    expect(recommendedTermsOf({ evaluation: {} })).toBeNull();
  });
});

describe('trimmedNote', () => {
  it('trims, and reads nothing or only spaces as no note', () => {
    expect(trimmedNote('  hello  ')).toBe('hello');
    expect(trimmedNote('   ')).toBeNull();
    expect(trimmedNote('')).toBeNull();
    expect(trimmedNote(null)).toBeNull();
    expect(trimmedNote(undefined)).toBeNull();
  });
});

describe('validateRecommendation', () => {
  const context: RecommendationContext = {
    product: {
      minAmount: toDecimal('20000.00'),
      maxAmount: toDecimal('500000.00'),
      minTenorMonths: 6,
      maxTenorMonths: 36,
    },
    requestedAmount: toDecimal('200000.00'),
    recommendedTerms: { amount: '160000.00', tenorMonths: 24 },
  };
  const NOTE = 'Lower instalment fits his take-home pay.';

  function counterOffer(overrides: Partial<RecommendationInput> = {}): RecommendationInput {
    return {
      decision: RecommendDecision.CounterOffer,
      amount: '120000.00',
      tenorMonths: 36,
      reasonCode: ReviewReasonCode.Affordability,
      note: NOTE,
      ...overrides,
    };
  }

  describe('approve', () => {
    it('needs no reason and no note', () => {
      expect(validateRecommendation({ decision: RecommendDecision.Approve }, context)).toEqual([]);
    });

    it('may carry a reason code and a note', () => {
      expect(
        validateRecommendation(
          { decision: RecommendDecision.Approve, reasonCode: ReviewReasonCode.Other, note: 'Checked twice.' },
          context,
        ),
      ).toEqual([]);
    });

    it('refuses an amount or a tenor, which only a counter-offer sends', () => {
      expect(
        validateRecommendation({ decision: RecommendDecision.Approve, amount: '160000.00', tenorMonths: 24 }, context),
      ).toEqual([
        { field: 'amount', message: REVIEW_MESSAGES.termsOnlyForCounterOffer },
        { field: 'tenorMonths', message: REVIEW_MESSAGES.termsOnlyForCounterOffer },
      ]);
    });

    it('reads null terms as not sent', () => {
      expect(
        validateRecommendation({ decision: RecommendDecision.Approve, amount: null, tenorMonths: null }, context),
      ).toEqual([]);
    });

    it('refuses a note longer than 1000 characters', () => {
      expect(
        validateRecommendation({ decision: RecommendDecision.Approve, note: 'x'.repeat(1001) }, context),
      ).toEqual([{ field: 'note', message: REVIEW_MESSAGES.noteTooLong }]);
    });
  });

  describe('decline', () => {
    it('needs a reason code and a note', () => {
      expect(validateRecommendation({ decision: RecommendDecision.Decline }, context)).toEqual([
        { field: 'reasonCode', message: REVIEW_MESSAGES.overrideReasonRequired },
        { field: 'note', message: REVIEW_MESSAGES.overrideReasonRequired },
      ]);
    });

    it('is valid with a reason code and a note', () => {
      expect(
        validateRecommendation(
          { decision: RecommendDecision.Decline, reasonCode: ReviewReasonCode.Policy, note: 'Outside policy.' },
          context,
        ),
      ).toEqual([]);
    });

    it('refuses a note of only spaces', () => {
      expect(
        validateRecommendation(
          { decision: RecommendDecision.Decline, reasonCode: ReviewReasonCode.Policy, note: '    ' },
          context,
        ),
      ).toEqual([{ field: 'note', message: REVIEW_MESSAGES.overrideReasonRequired }]);
    });

    it('accepts a note of exactly 1000 characters and refuses 1001', () => {
      const base = { decision: RecommendDecision.Decline, reasonCode: ReviewReasonCode.Policy } as const;
      expect(validateRecommendation({ ...base, note: 'x'.repeat(1000) }, context)).toEqual([]);
      expect(validateRecommendation({ ...base, note: 'x'.repeat(1001) }, context)).toEqual([
        { field: 'note', message: REVIEW_MESSAGES.noteTooLong },
      ]);
    });

    it('counts the trimmed note, so padding does not tip it over 1000', () => {
      expect(
        validateRecommendation(
          {
            decision: RecommendDecision.Decline,
            reasonCode: ReviewReasonCode.Policy,
            note: `  ${'x'.repeat(1000)}  `,
          },
          context,
        ),
      ).toEqual([]);
    });

    it('refuses an amount or a tenor', () => {
      expect(
        validateRecommendation(
          { decision: RecommendDecision.Decline, reasonCode: ReviewReasonCode.Policy, note: 'n', amount: '1.00' },
          context,
        ),
      ).toEqual([{ field: 'amount', message: REVIEW_MESSAGES.termsOnlyForCounterOffer }]);
    });
  });

  describe('counter-offer', () => {
    it('is valid inside the product limits, at most the request, and different from the recommended terms', () => {
      expect(validateRecommendation(counterOffer(), context)).toEqual([]);
    });

    it('needs a reason code and a note, on both fields', () => {
      expect(validateRecommendation(counterOffer({ reasonCode: null, note: null }), context)).toEqual([
        { field: 'reasonCode', message: REVIEW_MESSAGES.overrideReasonRequired },
        { field: 'note', message: REVIEW_MESSAGES.overrideReasonRequired },
      ]);
    });

    it('needs an amount and a tenor', () => {
      expect(validateRecommendation(counterOffer({ amount: null, tenorMonths: null }), context)).toEqual([
        { field: 'amount', message: REVIEW_MESSAGES.counterOfferAmountRequired },
        { field: 'tenorMonths', message: REVIEW_MESSAGES.counterOfferTenorRequired },
      ]);
    });

    it('refuses an amount above the requested amount', () => {
      expect(validateRecommendation(counterOffer({ amount: '210000.00' }), context)).toEqual([
        { field: 'amount', message: "A counter-offer can't be more than the amount requested (₱200,000.00)." },
      ]);
    });

    it('accepts exactly the requested amount, and refuses one centavo more', () => {
      expect(validateRecommendation(counterOffer({ amount: '200000.00' }), context)).toEqual([]);
      expect(validateRecommendation(counterOffer({ amount: '200000.01' }), context)).toEqual([
        { field: 'amount', message: REVIEW_MESSAGES.counterOfferAboveRequest('200000.00') },
      ]);
    });

    it('compares a short amount by value, not as text ("9" is below "20000")', () => {
      expect(validateRecommendation(counterOffer({ amount: '9' }), context)).toEqual([
        { field: 'amount', message: 'Amount must be between ₱20,000.00 and ₱500,000.00.' },
      ]);
    });

    it('accepts exactly the product minimum, and refuses one centavo below', () => {
      expect(validateRecommendation(counterOffer({ amount: '20000.00' }), context)).toEqual([]);
      expect(validateRecommendation(counterOffer({ amount: '19999.99' }), context)).toEqual([
        { field: 'amount', message: 'Amount must be between ₱20,000.00 and ₱500,000.00.' },
      ]);
    });

    it('reports the product range, not the request, when the amount is above both', () => {
      const wide = { ...context, requestedAmount: toDecimal('900000.00') };
      expect(validateRecommendation(counterOffer({ amount: '500000.01' }), wide)).toEqual([
        { field: 'amount', message: 'Amount must be between ₱20,000.00 and ₱500,000.00.' },
      ]);
    });

    it('refuses an amount that is not a decimal string', () => {
      expect(validateRecommendation(counterOffer({ amount: '120,000' }), context)).toEqual([
        { field: 'amount', message: INPUT_MESSAGES.amountInvalid },
      ]);
    });

    it.each([5, 37, 48])('refuses a tenor of %i months', (tenorMonths) => {
      expect(validateRecommendation(counterOffer({ tenorMonths }), context)).toEqual([
        { field: 'tenorMonths', message: 'Tenor must be 6 to 36 months.' },
      ]);
    });

    it.each([6, 36])('accepts a tenor of %i months, at a limit', (tenorMonths) => {
      expect(validateRecommendation(counterOffer({ tenorMonths }), context)).toEqual([]);
    });

    it('refuses terms equal to the recommended terms, with the error on "decision"', () => {
      expect(validateRecommendation(counterOffer({ amount: '160000.00', tenorMonths: 24 }), context)).toEqual([
        { field: 'decision', message: 'These are the recommended terms. Choose Approve instead.' },
      ]);
    });

    it('compares the amounts by value, so "160000" equals "160000.00"', () => {
      expect(validateRecommendation(counterOffer({ amount: '160000', tenorMonths: 24 }), context)).toEqual([
        { field: 'decision', message: REVIEW_MESSAGES.counterOfferEqualsRecommended },
      ]);
    });

    it('accepts the recommended amount over another tenor, and another amount over the recommended tenor', () => {
      expect(validateRecommendation(counterOffer({ amount: '160000.00', tenorMonths: 36 }), context)).toEqual([]);
      expect(validateRecommendation(counterOffer({ amount: '150000.00', tenorMonths: 24 }), context)).toEqual([]);
    });

    it('has nothing to equal when the decision recommended no amount', () => {
      const noAmount: RecommendationContext = { ...context, recommendedTerms: { amount: null, tenorMonths: 24 } };
      expect(validateRecommendation(counterOffer({ amount: '30000.00', tenorMonths: 24 }), noAmount)).toEqual([]);
      expect(
        validateRecommendation(counterOffer({ amount: '30000.00', tenorMonths: 24 }), { ...context, recommendedTerms: null }),
      ).toEqual([]);
    });

    it('does not add the "equal" error when the amount is already out of range', () => {
      const same: RecommendationContext = { ...context, recommendedTerms: { amount: '10000.00', tenorMonths: 24 } };
      expect(validateRecommendation(counterOffer({ amount: '10000.00', tenorMonths: 24 }), same)).toEqual([
        { field: 'amount', message: 'Amount must be between ₱20,000.00 and ₱500,000.00.' },
      ]);
    });
  });
});
