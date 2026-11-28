import Decimal from 'decimal.js';

/**
 * The one money helper (ADR-001 R2). Amounts and rates are decimal.js values,
 * never JavaScript numbers; they travel as decimal strings (R3).
 */
export const MoneyDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type MoneyDecimal = Decimal;

const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;

export class InvalidDecimalError extends Error {
  constructor(value: unknown) {
    super(`Expected a decimal string, got ${typeof value}`);
    this.name = 'InvalidDecimalError';
  }
}

export class TooManyDecimalPlacesError extends Error {
  constructor(scale: number) {
    super(`Value has more than ${scale} decimal places`);
    this.name = 'TooManyDecimalPlacesError';
  }
}

/** Parses a decimal string such as "120000.00". Numbers are refused on purpose. */
export function toDecimal(value: string): MoneyDecimal {
  if (typeof value !== 'string' || !DECIMAL_STRING.test(value)) {
    throw new InvalidDecimalError(value);
  }
  return new MoneyDecimal(value);
}

/** Rounds half-up to the centavo (ADR-001 R5, R8). */
export function roundToCentavo(value: MoneyDecimal): MoneyDecimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Formats an amount as a decimal string with exactly two places, e.g. "5253.33". */
export function formatAmount(value: MoneyDecimal): string {
  return roundToCentavo(value).toFixed(2);
}

/** Like `formatAmount`, but a missing amount stays null (a decline or a return stores no terms). */
export function formatAmountOrNull(value: MoneyDecimal | null): string | null {
  return value === null ? null : formatAmount(value);
}
