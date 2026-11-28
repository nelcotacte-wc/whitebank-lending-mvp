import { REVIEW_REASON_CODES, REVIEW_REASON_TEXT, ReviewReasonCode, isReviewReasonCode } from './review';

// referral-recommendation › "Reason codes read plainly". The wording below is
// copied from the Scenario, not from the implementation.
const SCENARIO_WORDING: ReadonlyArray<readonly [string, string]> = [
  ['RVW_AFFORDABILITY', "Affordability: a lower instalment fits the applicant's income."],
  ['RVW_CREDIT_HISTORY', 'Credit history: the bureau file calls for a more cautious amount.'],
  ['RVW_INCOME_EVIDENCE', 'Income evidence: the verified income does not support the terms.'],
  ['RVW_POLICY', "Lending policy: the case is outside the bank's policy."],
  ['RVW_OTHER', 'Other: see the note.'],
];

describe('review reason codes read plainly', () => {
  it.each(SCENARIO_WORDING)('%s reads exactly as the Scenario words it', (code, wording) => {
    expect(REVIEW_REASON_TEXT[code as ReviewReasonCode]).toBe(wording);
  });

  it('lists exactly the five codes from the Scenario', () => {
    expect([...REVIEW_REASON_CODES].sort()).toEqual(SCENARIO_WORDING.map(([code]) => code).sort());
    expect(REVIEW_REASON_CODES).toHaveLength(5);
  });

  it('exposes exactly the five codes through ReviewReasonCode', () => {
    expect(Object.values(ReviewReasonCode).sort()).toEqual(SCENARIO_WORDING.map(([code]) => code).sort());
  });

  it('has wording for exactly the five codes and no others', () => {
    expect(Object.keys(REVIEW_REASON_TEXT).sort()).toEqual(SCENARIO_WORDING.map(([code]) => code).sort());
  });

  it.each(SCENARIO_WORDING)('accepts %s as a review reason code', (code) => {
    expect(isReviewReasonCode(code)).toBe(true);
  });

  it.each([['RVW_UNKNOWN'], ['rvw_policy'], [''], [' RVW_POLICY']])(
    'rejects %p as a review reason code',
    (value) => {
      expect(isReviewReasonCode(value)).toBe(false);
    },
  );

  it.each([[undefined], [null], [5], [{}], [['RVW_POLICY']]])(
    'rejects the non-string %p as a review reason code',
    (value) => {
      expect(isReviewReasonCode(value)).toBe(false);
    },
  );
});
