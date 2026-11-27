import type { PortCallOptions } from './service-unavailable.error';

/** Name of the simulated KYC/AML provider. The adapter and a stored failed call both carry it. */
export const SIMULATED_KYC_AML_PROVIDER = 'Simulated KYC/AML Service';

/** Injection token for the KYC/AML port. */
export const KYC_AML_PORT = Symbol('KycAmlPort');

export interface KycAmlRequest {
  readonly tenantId: string;
  readonly applicantId: string;
  /** Synthetic customer reference, e.g. "SYN-0003". The simulated service keys its results by it. */
  readonly customerRef: string;
}

/** A match on the simulated sanctions list. */
export interface SanctionsMatch {
  /** Always the simulated list, e.g. "Simulated sanctions list". */
  readonly list: string;
  /** Synthetic entry, e.g. "SIMULATED WATCHLIST ENTRY 0003". */
  readonly entryName: string;
}

/** An identity and sanctions screening result. Always labelled simulated; no real watchlist is ever used. */
export interface KycAmlResult {
  readonly simulated: true;
  /** Name of the simulated provider. */
  readonly provider: string;
  /** Synthetic screening reference, e.g. "SIM-KYC-0001". */
  readonly reference: string;
  /** ISO 8601 instant the screening was produced. */
  readonly producedAt: string;
  readonly identityVerified: boolean;
  /** Null when the applicant is clear. */
  readonly sanctionsMatch: SanctionsMatch | null;
}

export interface KycAmlPort {
  /** Rejects with ServiceUnavailableError when the service is in outage; never resolves in timeout mode until aborted. */
  screen(request: KycAmlRequest, options: PortCallOptions): Promise<KycAmlResult>;
}
