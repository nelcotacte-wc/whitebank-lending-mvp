import { createHash } from 'node:crypto';
import { formatAmount, type SubmitApplicationRequest, toDecimal } from '@whitebank-lending-mvp/core';

/**
 * SHA-256 of the validated body as canonical JSON (design D2): keys sorted,
 * amounts as normalised two-decimal strings, consents sorted and de-duplicated.
 * "150000" and "150000.00" are the same request; a different amount is not.
 */
export function submissionFingerprint(request: SubmitApplicationRequest): string {
  return createHash('sha256').update(canonicalJson(canonicalBody(request))).digest('hex');
}

function canonicalBody(request: SubmitApplicationRequest): Record<string, unknown> {
  return {
    applicantId: request.applicantId.toLowerCase(),
    amount: formatAmount(toDecimal(request.amount)),
    tenorMonths: request.tenorMonths,
    declaredMonthlyIncome: formatAmount(toDecimal(request.declaredMonthlyIncome)),
    verifiedMonthlyIncome: formatAmount(toDecimal(request.verifiedMonthlyIncome)),
    consents: [...new Set(request.consents)].sort(),
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
