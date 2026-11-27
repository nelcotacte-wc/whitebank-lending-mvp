/*
 * The framework-free half of the ADR-001 R2 money helper: exact parsing, comparison and
 * formatting of non-negative decimal strings (R3) for the consoles and the form schemas. It uses
 * bigint and no JavaScript number, and this folder must not import decimal.js, so the arithmetic
 * that needs it (interest, instalments, fees) stays in the money helper of packages/core, and
 * every other place that handles a peso amount goes through one of these functions.
 */

const NON_NEGATIVE_DECIMAL = /^(\d+)(?:\.(\d+))?$/;

function parseDecimal(value: string): RegExpExecArray {
  const match = typeof value === 'string' ? NON_NEGATIVE_DECIMAL.exec(value) : null;
  if (!match) {
    throw new RangeError('Expected a non-negative decimal string');
  }
  return match;
}

/** True for a plain non-negative decimal string such as "189119.88"; false for anything else, including a number. */
export function isDecimalString(value: string): boolean {
  return typeof value === 'string' && NON_NEGATIVE_DECIMAL.test(value);
}

/** value x 10^scale as an integer, rounded half-up. Throws on anything but a non-negative decimal string. */
function scaledHalfUp(value: string, scale: number): bigint {
  const match = parseDecimal(value);
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  const kept = fraction.padEnd(scale, '0').slice(0, scale);
  const roundUp = (fraction[scale] ?? '0') >= '5';
  return BigInt(whole + kept) + (roundUp ? 1n : 0n);
}

/**
 * A decimal string as whole centavos, rounded half-up past the second decimal (ADR-001 R8 rule).
 * toCentavos('189119.88') is 18911988n. Throws a RangeError on anything but a non-negative decimal string.
 */
export function toCentavos(value: string): bigint {
  return scaledHalfUp(value, 2);
}

/**
 * Compares two decimal strings exactly, whatever their number of decimals: -1 when a is below b,
 * 0 when they are equal ('1.5' and '1.50'), 1 when a is above b. Throws a RangeError on anything but
 * a non-negative decimal string.
 */
export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  const left = parseDecimal(a);
  const right = parseDecimal(b);
  const scale = Math.max(left[2]?.length ?? 0, right[2]?.length ?? 0);
  const scaled = (match: RegExpExecArray): bigint => BigInt((match[1] ?? '0') + (match[2] ?? '').padEnd(scale, '0'));
  const x = scaled(left);
  const y = scaled(right);
  if (x === y) {
    return 0;
  }
  return x < y ? -1 : 1;
}

/**
 * A ratio as a percentage: half-up to one decimal, trailing ".0" dropped.
 * formatPercent('0.141176') is "14.1%" and formatPercent('0.43') is "43%".
 */
export function formatPercent(ratio: string): string {
  const tenths = scaledHalfUp(ratio, 3);
  const whole = tenths / 10n;
  const tenth = tenths % 10n;
  return tenth === 0n ? `${whole}%` : `${whole}.${tenth}%`;
}

/** Pesos from a decimal string, to the centavo with thousands separators: "₱20,000.00". */
export function formatPesos(amount: string): string {
  const centavos = toCentavos(amount);
  const pesos = (centavos / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `₱${pesos}.${(centavos % 100n).toString().padStart(2, '0')}`;
}
