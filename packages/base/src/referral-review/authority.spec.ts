import { REVIEW_MESSAGES, toDecimal } from '@whitebank-lending-mvp/core';
import { type AuthorityLimits, authorityCovers, AuthorityShortfall, sortedGrades } from './authority';

const BEN: AuthorityLimits = { maxAmount: toDecimal('250000.00'), grades: ['A', 'B', 'C'] };

describe('authorityCovers (credit-approval: authority is checked on the amount being approved and the grade)', () => {
  it('covers an amount below the limit', () => {
    expect(authorityCovers(BEN, toDecimal('240000.00'), 'B')).toEqual({ covers: true });
  });

  it('covers an amount exactly on the limit (250000.00)', () => {
    expect(authorityCovers(BEN, toDecimal('250000.00'), 'B')).toEqual({ covers: true });
  });

  it('does not cover one centavo above the limit (250000.01) and names the amount and the limit', () => {
    const verdict = authorityCovers(BEN, toDecimal('250000.01'), 'B');

    expect(verdict).toEqual({
      covers: false,
      shortfall: AuthorityShortfall.AmountAboveLimit,
      message: '₱250,000.01 is above your approval authority of ₱250,000.00.',
      detail:
        '₱250,000.01 is above your approval authority of ₱250,000.00. An approver with a higher authority must decide this case.',
    });
  });

  it("words the refusal of Rafael Gomez's 480000.00 exactly as the spec does", () => {
    const verdict = authorityCovers(BEN, toDecimal('480000.00'), 'B');

    expect(verdict.covers === false && verdict.detail).toBe(
      '₱480,000.00 is above your approval authority of ₱250,000.00. An approver with a higher authority must decide this case.',
    );
  });

  it('compares as decimals: "250000" and "250000.00" are the same limit, and a digit past a double\'s precision still counts', () => {
    expect(authorityCovers({ ...BEN, maxAmount: toDecimal('250000') }, toDecimal('250000.00'), 'A').covers).toBe(true);
    const huge: AuthorityLimits = { maxAmount: toDecimal('9007199254740993.00'), grades: ['A'] };
    expect(authorityCovers(huge, toDecimal('9007199254740993.00'), 'A').covers).toBe(true);
    expect(authorityCovers(huge, toDecimal('9007199254740993.01'), 'A').covers).toBe(false);
  });

  it('does not cover a grade outside the authority and says which grades are covered', () => {
    const abOnly: AuthorityLimits = { maxAmount: toDecimal('1000000.00'), grades: ['A', 'B'] };

    const verdict = authorityCovers(abOnly, toDecimal('120000.00'), 'C');

    expect(verdict).toEqual({
      covers: false,
      shortfall: AuthorityShortfall.GradeOutside,
      message: 'Grade C is outside your approval grades (A, B).',
      detail: REVIEW_MESSAGES.gradeOutsideAuthorityDetail('C', ['A', 'B']),
    });
    expect(verdict.covers === false && verdict.detail).toContain('Grade C is outside your approval grades (A, B)');
  });

  it('lists the grades in letter order whatever order they were stored in', () => {
    const verdict = authorityCovers({ maxAmount: toDecimal('1000000.00'), grades: ['B', 'A'] }, toDecimal('1.00'), 'E');

    expect(verdict.covers === false && verdict.message).toBe('Grade E is outside your approval grades (A, B).');
    expect(sortedGrades(['C', 'A', 'B'])).toEqual(['A', 'B', 'C']);
  });

  it('names the amount first when both the amount and the grade fall outside', () => {
    const verdict = authorityCovers(BEN, toDecimal('300000.00'), 'E');

    expect(verdict.covers === false && verdict.shortfall).toBe(AuthorityShortfall.AmountAboveLimit);
  });

  it('never covers with no authority recorded, whatever the amount and grade', () => {
    const verdict = authorityCovers(null, toDecimal('1.00'), 'A');

    expect(verdict).toEqual({
      covers: false,
      shortfall: AuthorityShortfall.NoAuthority,
      message: 'You have no approval authority recorded.',
      detail: 'You have no approval authority recorded.',
    });
  });
});
