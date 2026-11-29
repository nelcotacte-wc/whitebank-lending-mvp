import { isDecimalString, type ServiceResultView } from '@whitebank-lending-mvp/core/api';
import { NO_VALUE } from '../../no-value';

/** "Answered", or "Unavailable (simulated outage)" when the simulated service did not answer. */
export function availabilityText(result: Pick<ServiceResultView, 'availability' | 'cause'>): string {
  if (result.availability === 'available') {
    return 'Answered';
  }
  return result.cause ? `Unavailable (simulated ${result.cause})` : 'Unavailable';
}

/**
 * The keys of a simulated service result's details that hold an amount of money, as decimal strings. Their values read
 * as pesos, like every other amount. Every other detail is shown as it arrived.
 */
const MONEY_DETAIL_KEYS: ReadonlySet<string> = new Set(['monthlyObligations']);

/** The amount, when this detail is a money value (a money key holding a decimal string); otherwise null. */
export function moneyDetailAmount(key: string, value: string | number | boolean | null): string | null {
  return typeof value === 'string' && MONEY_DETAIL_KEYS.has(key) && isDecimalString(value) ? value : null;
}

/** One non-money detail value of a service result as text: "Yes" or "No" for a flag, the dash for none, else as received. */
export function serviceDetailText(value: string | number | boolean | null): string {
  if (value === null) {
    return NO_VALUE;
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  return String(value);
}
