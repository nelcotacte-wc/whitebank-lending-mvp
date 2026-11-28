import type { MoneyDecimal } from '@whitebank-lending-mvp/core';

/** A non-negative decimal string with at most two decimal places: an amount (ADR-001 R3). */
export const AMOUNT_FORMAT = /^\d+(\.\d{1,2})?$/;

/** A non-negative decimal string with at most four decimal places: a percent rate. */
export const RATE_FORMAT = /^\d+(\.\d{1,4})?$/;

const RATE_PLACES = 4;

/** A monthly add-on or fee rate as the port shows it: four decimal places, e.g. "1.6000". */
export function formatRate(rate: MoneyDecimal): string {
  return rate.toFixed(RATE_PLACES);
}
