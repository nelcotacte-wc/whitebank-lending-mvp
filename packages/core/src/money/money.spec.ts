import { formatAmount, formatAmountOrNull, InvalidDecimalError, roundToCentavo, toDecimal, TooManyDecimalPlacesError } from './money';
import { numericTransformer } from './numeric-transformer';

describe('money helper (ADR-001)', () => {
  it('parses decimal strings exactly', () => {
    expect(toDecimal('0.1').plus(toDecimal('0.2')).toFixed(2)).toBe('0.30');
  });

  it.each(['', 'abc', '1e5', '1,000.00', ' 1.00'])('refuses the non-decimal string %p', (value) => {
    expect(() => toDecimal(value)).toThrow(InvalidDecimalError);
  });

  it('refuses a JavaScript number at runtime', () => {
    expect(() => toDecimal(1000 as unknown as string)).toThrow(InvalidDecimalError);
  });

  it.each([
    ['5253.335', '5253.34'],
    ['5253.334', '5253.33'],
    ['2400.005', '2400.01'],
    ['-1.005', '-1.01'],
  ])('rounds %s half-up to %s', (input, expected) => {
    expect(roundToCentavo(toDecimal(input)).toFixed(2)).toBe(expected);
  });

  it('formats with exactly two places', () => {
    expect(formatAmount(toDecimal('120000'))).toBe('120000.00');
  });

  it('formats a present amount like formatAmount and keeps a missing one null', () => {
    expect(formatAmountOrNull(toDecimal('120000'))).toBe('120000.00');
    expect(formatAmountOrNull(null)).toBeNull();
  });
});

describe('numeric column transformer', () => {
  it('round-trips an amount at scale 2', () => {
    const amount = numericTransformer(2);
    const stored = amount.to(amount.from('1000000.00'));
    expect(stored).toBe('1000000.00');
  });

  it('round-trips a percent rate at scale 4', () => {
    const rate = numericTransformer(4);
    expect(rate.to(rate.from('1.2000'))).toBe('1.2000');
    expect(rate.from('1.2000')?.toFixed(4)).toBe('1.2000');
  });

  it('passes null through', () => {
    expect(numericTransformer(2).from(null)).toBeNull();
    expect(numericTransformer(2).to(null)).toBeNull();
  });

  it('refuses a JavaScript number when writing', () => {
    expect(() => numericTransformer(2).to(1000 as never)).toThrow(InvalidDecimalError);
  });

  it('refuses a non-numeric string when reading', () => {
    expect(() => numericTransformer(2).from('NaN')).toThrow(InvalidDecimalError);
  });

  it('refuses more decimal places than the column holds instead of rounding', () => {
    expect(() => numericTransformer(2).to(toDecimal('10.005'))).toThrow(TooManyDecimalPlacesError);
    expect(() => numericTransformer(4).to(toDecimal('1.20005'))).toThrow(TooManyDecimalPlacesError);
  });

  it('accepts trailing zeros beyond the scale, which carry no extra precision', () => {
    expect(numericTransformer(2).to(toDecimal('10.500'))).toBe('10.50');
  });
});
