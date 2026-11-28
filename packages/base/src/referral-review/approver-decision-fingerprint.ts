import type { ApproverDecisionRequest } from '@whitebank-lending-mvp/core';
import { fingerprintOf } from '../idempotency';
import { trimmedNote } from './approvability';

/**
 * SHA-256 of `{ applicationId, body }` as canonical JSON (design D6): the note
 * trimmed, absent fields as null, the application id in lower case. The same
 * key on another case, or with another decision, is a different request.
 */
export function approverDecisionFingerprint(applicationId: string, request: ApproverDecisionRequest): string {
  return fingerprintOf({
    applicationId: applicationId.toLowerCase(),
    body: {
      version: request.version,
      decision: request.decision,
      reasonCode: request.reasonCode ?? null,
      note: trimmedNote(request.note),
    },
  });
}
