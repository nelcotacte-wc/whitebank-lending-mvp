import { formatAmount, type RecommendRequest, toDecimal } from '@whitebank-lending-mvp/core';
import { fingerprintOf } from '../idempotency';
import { trimmedNote } from './approvability';

/**
 * SHA-256 of `{ applicationId, body }` as canonical JSON (design D6): amounts as
 * two-decimal strings, the note trimmed, absent fields as null. "120000" and
 * "120000.00" are the same request; the same key on another case is not.
 */
export function recommendationFingerprint(applicationId: string, request: RecommendRequest): string {
  return fingerprintOf({
    applicationId: applicationId.toLowerCase(),
    body: {
      version: request.version,
      decision: request.decision,
      amount: request.amount === undefined || request.amount === null ? null : formatAmount(toDecimal(request.amount)),
      tenorMonths: request.tenorMonths ?? null,
      reasonCode: request.reasonCode ?? null,
      note: trimmedNote(request.note),
    },
  });
}
