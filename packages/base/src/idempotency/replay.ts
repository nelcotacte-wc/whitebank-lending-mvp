import { IdempotencyKeyReusedError } from '@whitebank-lending-mvp/core';
import { QueryFailedError } from 'typeorm';

/** Postgres unique_violation. */
export const UNIQUE_VIOLATION = '23505';

/** What a stored record remembers about the request that created it. */
export interface StoredRequest {
  readonly userId: string;
  readonly fingerprint: string;
}

/** Who is asking now, and what they asked. */
export interface IncomingRequest {
  readonly userId: string;
  readonly fingerprint: string;
}

/**
 * A key that was used before: the same user with the same body is a replay (returns normally);
 * anything else reusing the key is refused.
 *
 * @throws IdempotencyKeyReusedError (409) when the key was used by another user or for another body.
 */
export function assertReplay(stored: StoredRequest, incoming: IncomingRequest): void {
  if (stored.userId !== incoming.userId || stored.fingerprint !== incoming.fingerprint) {
    throw new IdempotencyKeyReusedError();
  }
}

/** True for a unique violation on one of the named constraints or indexes. */
export function isUniqueViolationOn(error: unknown, constraints: readonly string[]): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const driver = error.driverError as { code?: string; constraint?: string } | undefined;
  return driver?.code === UNIQUE_VIOLATION && driver.constraint !== undefined && constraints.includes(driver.constraint);
}
