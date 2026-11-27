import { InvalidDecimalError, type MoneyDecimal, toDecimal, TooManyDecimalPlacesError } from './money';

/** Structural match for TypeORM's ValueTransformer, so core needs no TypeORM import. */
export interface NumericColumnTransformer {
  to(value: MoneyDecimal | null | undefined): string | null | undefined;
  from(value: string | null): MoneyDecimal | null;
}

/**
 * Maps a PostgreSQL numeric column to and from decimal.js (ADR-001 R2).
 * `scale` is the column's scale: 2 for amounts, 4 for percent rates. A value with
 * more decimal places than the column is refused, never silently rounded (ADR-001).
 */
export function numericTransformer(scale: number): NumericColumnTransformer {
  return {
    to(value) {
      if (value === null || value === undefined) {
        return value;
      }
      if (!isDecimal(value)) {
        throw new InvalidDecimalError(value);
      }
      if (value.decimalPlaces() > scale) {
        throw new TooManyDecimalPlacesError(scale);
      }
      return value.toFixed(scale);
    },
    from(value) {
      return value === null ? null : toDecimal(value);
    },
  };
}

function isDecimal(value: unknown): value is MoneyDecimal {
  return typeof value === 'object' && value !== null && 'toFixed' in value && 'isFinite' in value;
}
