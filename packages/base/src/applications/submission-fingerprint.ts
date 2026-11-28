import { formatAmount, type SubmitApplicationRequest, toDecimal } from '@whitebank-lending-mvp/core';
import { fingerprintOf } from '../idempotency';

/**
 * SHA-256 of the validated body as canonical JSON (design D2): keys sorted,
 * amounts as normalised two-decimal strings, consents sorted and de-duplicated.
 * "150000" and "150000.00" are the same request; a different amount is not.
 */
export function submissionFingerprint(request: SubmitApplicationRequest): string {
  return fingerprintOf(canonicalBody(request));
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
