import type { PortCallOptions } from './service-unavailable.error';
import type { SimulatedResult } from './simulated-result';

/** Injection token for the disbursement port. */
export const DISBURSEMENT_PORT = Symbol('DisbursementPort');

export interface DisburseRequest {
  /** UUID of the tenant. */
  readonly tenantId: string;
  /** UUID the caller keeps across retries of the same disbursement. */
  readonly idempotencyKey: string;
  /** The loan account to pay, 1 to 64 visible ASCII characters (no spaces or control characters). */
  readonly accountNumber: string;
  /** Decimal string, e.g. "117600.00" (ADR-001 R3). Positive, at most the account's principal. */
  readonly amount: string;
  /** The synthetic settlement account to pay into, 10 to 16 digits (ADR-003 R6). Part of the request's identity. */
  readonly destinationAccount: string;
}

/** A simulated payout. `reference` is the disbursement reference. */
export interface Disbursement extends SimulatedResult {
  readonly accountNumber: string;
  readonly amount: string;
  /** The synthetic settlement account that was paid, as sent in the request. */
  readonly destinationAccount: string;
  /** ISO 8601 instant. */
  readonly disbursedAt: string;
}

export interface DisbursementPort {
  /**
   * Pays out once per account. The same key and request returns the same disbursement.
   * Rejects with ServiceRejectedError, or ServiceUnavailableError when the service is in outage;
   * in timeout mode it never resolves until aborted.
   */
  disburse(request: DisburseRequest, options?: PortCallOptions): Promise<Disbursement>;
}
