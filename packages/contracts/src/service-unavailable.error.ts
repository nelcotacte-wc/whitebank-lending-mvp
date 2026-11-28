/** The simulated external services the ports stand for. */
export type ServiceName = 'credit_bureau' | 'kyc_aml' | 'core_banking' | 'disbursement' | 'e_signature';

/** Why a service gave no answer: it failed at once, or it did not answer in time. */
export type ServiceUnavailableCause = 'outage' | 'timeout';

/** Options every port call takes. The caller owns the deadline and aborts through `signal`. */
export interface PortCallOptions {
  readonly signal?: AbortSignal;
}

/**
 * Thrown by an adapter when its service is unavailable. The caller maps it
 * (and an abort by its own deadline) to "unavailable with a cause".
 */
export class ServiceUnavailableError extends Error {
  constructor(
    readonly service: ServiceName,
    override readonly cause: ServiceUnavailableCause,
  ) {
    super(`Simulated service ${service} is unavailable (${cause})`);
    this.name = 'ServiceUnavailableError';
  }
}
