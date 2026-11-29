import { INPUT_MESSAGES, MAX_REVIEW_NOTE_LENGTH, REVIEW_MESSAGES } from '@whitebank-lending-mvp/core/api';
import { describe, expect, it } from 'vitest';
import { decidedTermsText, differsText, rateText, recommendationText } from './review-text';
import { declineErrors, recommendationErrors, returnErrors } from './review-validation';

const COUNTER = { decision: 'counter_offer', amount: '120000', tenorMonths: '36', reasonCode: 'RVW_AFFORDABILITY', note: 'Lower instalment.' } as const;

describe('recommendationErrors', () => {
  it('asks for a choice first', () => {
    expect(recommendationErrors({ ...COUNTER, decision: '' })).toEqual([{ field: 'decision', message: REVIEW_MESSAGES.decisionRequired }]);
  });

  it('needs nothing more for an approval', () => {
    expect(recommendationErrors({ decision: 'approve', amount: '', tenorMonths: '', reasonCode: '', note: '' })).toEqual([]);
  });

  it('accepts a complete counter-offer', () => {
    expect(recommendationErrors(COUNTER)).toEqual([]);
  });

  it('needs a reason and a note for a counter-offer, each named on its own field', () => {
    expect(recommendationErrors({ ...COUNTER, reasonCode: '', note: '   ' })).toEqual([
      { field: 'reasonCode', message: 'Choose a reason.' },
      { field: 'note', message: 'Enter a note.' },
    ]);
  });

  it('names only the note when a decline has a reason code but no note', () => {
    expect(recommendationErrors({ decision: 'decline', amount: '', tenorMonths: '', reasonCode: 'RVW_POLICY', note: '' })).toEqual([
      { field: 'note', message: 'Enter a note.' },
    ]);
  });

  it('needs a reason and a note for a decline but no terms', () => {
    expect(recommendationErrors({ decision: 'decline', amount: '', tenorMonths: '', reasonCode: '', note: '' })).toEqual([
      { field: 'reasonCode', message: 'Choose a reason.' },
      { field: 'note', message: 'Enter a note.' },
    ]);
  });

  it('checks the shape of the counter-offer terms', () => {
    expect(recommendationErrors({ ...COUNTER, amount: '12k', tenorMonths: '3.5' })).toEqual([
      { field: 'amount', message: INPUT_MESSAGES.amountInvalid },
      { field: 'tenorMonths', message: INPUT_MESSAGES.tenorInvalid },
    ]);
  });

  it('limits the note to the length the API allows', () => {
    const tooLong = 'x'.repeat(MAX_REVIEW_NOTE_LENGTH + 1);

    expect(recommendationErrors({ ...COUNTER, note: tooLong })).toEqual([{ field: 'note', message: REVIEW_MESSAGES.noteTooLong }]);
    expect(recommendationErrors({ decision: 'approve', amount: '', tenorMonths: '', reasonCode: '', note: tooLong })).toEqual([
      { field: 'note', message: REVIEW_MESSAGES.noteTooLong },
    ]);
  });
});

describe('approver form errors', () => {
  it('needs a reason code and a note to decline', () => {
    expect(declineErrors('', '')).toEqual([
      { field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeRequired },
      { field: 'note', message: REVIEW_MESSAGES.noteRequired },
    ]);
    expect(declineErrors('RVW_POLICY', 'Outside policy.')).toEqual([]);
  });

  it('needs only a note to return', () => {
    expect(returnErrors(' ')).toEqual([{ field: 'note', message: REVIEW_MESSAGES.noteRequired }]);
    expect(returnErrors('Please re-check the income.')).toEqual([]);
  });
});

describe('review wording', () => {
  it('reads a recommendation the way the spec words it', () => {
    expect(recommendationText({ decision: 'counter_offer', amount: '120000.00', tenorMonths: 36 })).toBe('Counter-offer ₱120,000.00 over 36 months');
    expect(recommendationText({ decision: 'approve', amount: '480000.00', tenorMonths: 36 })).toBe('Approve ₱480,000.00 over 36 months');
    expect(recommendationText({ decision: 'decline', amount: null, tenorMonths: null })).toBe('Decline');
  });

  it('says how a recommendation differs from the automated one', () => {
    expect(differsText({ amount: '160000.00', tenorMonths: 24, note: null })).toBe(
      'Differs from the automated recommendation (₱160,000.00 over 24 months)',
    );
    expect(differsText(null)).toBe('Differs from the automated recommendation (no recommended terms)');
  });

  it('reads the terms an approver decides on, with the rate when the case has one', () => {
    const terms = { amount: '120000.00', tenorMonths: 36, grade: 'C' } as const;

    expect(decidedTermsText({ ...terms, monthlyRatePercent: '1.6000' })).toBe('₱120,000.00 over 36 months, grade C, 1.6% a month');
    expect(decidedTermsText(terms)).toBe('₱120,000.00 over 36 months, grade C');
  });

  it.each([
    ['1.6000', '1.6%'],
    ['1.2000', '1.2%'],
    ['2.0000', '2%'],
    ['1.25', '1.25%'],
    ['3', '3%'],
    ['10.0', '10%'],
  ])('reads the rate %s as %s without rounding', (rate, expected) => {
    expect(rateText(rate)).toBe(expected);
  });
});
