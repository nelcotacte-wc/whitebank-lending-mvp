import type { RecheckRequest } from '@whitebank-lending-mvp/core';
import { fingerprintOf } from '../idempotency';

/**
 * SHA-256 of `{ applicationId, body }` as canonical JSON (design D5): the application id in lower case, the
 * service and the version the page was rendered from. The same key for another case, service or version is
 * another request.
 */
export function recheckFingerprint(applicationId: string, request: RecheckRequest): string {
  return fingerprintOf({
    applicationId: applicationId.toLowerCase(),
    body: { service: request.service, version: request.version },
  });
}
