import type { BookingActionRequest } from '@whitebank-lending-mvp/core';
import { fingerprintOf } from '../idempotency';

/** The actions whose keys are bound to `{ action, applicationId, body }` (design D8). Submit has its own fingerprint file. */
export const BookingActionName = {
  Check: 'check',
  BookingRetry: 'booking_retry',
  PayoutRetry: 'payout_retry',
} as const;
export type BookingActionName = (typeof BookingActionName)[keyof typeof BookingActionName];

/**
 * SHA-256 of `{ action, applicationId, body }` as canonical JSON (design D8) for a check or a retry. The same
 * key on another action, case or version is a different request; the same action, case and version is a replay.
 */
export function bookingActionFingerprint(action: BookingActionName, applicationId: string, request: BookingActionRequest): string {
  return fingerprintOf({ action, applicationId: applicationId.toLowerCase(), body: { version: request.version } });
}
