import { createHash } from 'node:crypto';

/**
 * Canonical JSON: object keys sorted, arrays in order, no whitespace. The caller normalises its own
 * values first (amounts to two decimals, ids to lower case, sets sorted), so equal requests give
 * equal text.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** SHA-256, as lower-case hex, of the canonical JSON of an already normalised body. */
export function fingerprintOf(canonicalBody: unknown): string {
  return createHash('sha256').update(canonicalJson(canonicalBody)).digest('hex');
}
