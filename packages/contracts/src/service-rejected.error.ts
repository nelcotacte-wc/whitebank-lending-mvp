import type { ServiceName } from './service-unavailable.error';

/** Why a service answered no. Retrying the same request will not help. */
export type ServiceRejectionCode =
  | 'INVALID_REQUEST'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'ALREADY_BOOKED'
  | 'ACCOUNT_NOT_FOUND'
  | 'ALREADY_DISBURSED';

/** What a rejection can tell the caller: the invalid field names, or the record that already exists. Never values. */
export interface ServiceRejectionDetails {
  readonly fields?: readonly string[];
  readonly existingReference?: string;
}

/**
 * Thrown by an adapter when the service answered and refused the request.
 * Unlike ServiceUnavailableError, the service did answer, so the caller does not retry.
 */
export class ServiceRejectedError extends Error {
  constructor(
    readonly service: ServiceName,
    readonly code: ServiceRejectionCode,
    readonly details: ServiceRejectionDetails = {},
  ) {
    super(`Simulated service ${service} rejected the request (${code})`);
    this.name = 'ServiceRejectedError';
  }
}
