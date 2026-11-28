import type { PortCallOptions } from './service-unavailable.error';

/** Name of the simulated e-signature provider. The adapter and a stored acceptance both carry it. */
export const SIMULATED_E_SIGNATURE_PROVIDER = 'Simulated e-signature';

/** Injection token for the e-signature port. */
export const E_SIGNATURE_PORT = Symbol('ESignaturePort');

export interface SignOfferRequest {
  readonly tenantId: string;
  /** The acceptance's Idempotency-Key. The same key gets the same signature reference. */
  readonly idempotencyKey: string;
  /** The applicant's synthetic customer reference, e.g. "SYN-0001". Opaque to the service. */
  readonly signerReference: string;
  /** The offer's id. */
  readonly documentReference: string;
  /** SHA-256 of the offer's figures. */
  readonly documentFingerprint: string;
}

/** A simulated e-signature. Always labelled simulated; no real signing provider is ever contacted. */
export interface OfferSignature {
  readonly simulated: true;
  /** Name of the simulated provider. */
  readonly provider: string;
  /** Synthetic reference, "SIM-ES-" followed by 12 upper-case hex characters. */
  readonly signatureReference: string;
  /** ISO 8601 instant the signature was produced. */
  readonly signedAt: string;
}

export interface ESignaturePort {
  /** Rejects with ServiceUnavailableError when the service is in outage; never resolves in timeout mode until aborted. */
  sign(request: SignOfferRequest, options?: PortCallOptions): Promise<OfferSignature>;
}
