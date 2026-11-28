import type { SubmitBookingRequest } from '@whitebank-lending-mvp/core';
import { fingerprintOf } from '../idempotency';

/** The action name a submit's fingerprint carries (design D8), so the same key on a check never matches it. */
export const SUBMIT_ACTION = 'submit';

/**
 * SHA-256 of `{ action, applicationId, body }` as canonical JSON (design D8). The same key on another
 * action, case or body is a different request; the same case and body is a replay. The body is taken
 * as sent, because the key is looked up before the destination is validated.
 */
export function submitBookingFingerprint(applicationId: string, request: SubmitBookingRequest): string {
  return fingerprintOf({
    action: SUBMIT_ACTION,
    applicationId: applicationId.toLowerCase(),
    body: { version: request.version, destinationAccount: request.destinationAccount },
  });
}
