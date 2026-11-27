import type { PortCallOptions } from './service-unavailable.error';

/** Name of the simulated credit bureau provider. The adapter and a stored failed call both carry it. */
export const SIMULATED_CREDIT_BUREAU_PROVIDER = 'Simulated Credit Bureau';

/** Injection token for the credit bureau port. */
export const CREDIT_BUREAU_PORT = Symbol('CreditBureauPort');

/** How much credit history the bureau holds: a full file, a thin file, or none. */
export type BureauFileDepth = 'full' | 'thin' | 'none';

export interface CreditBureauRequest {
  readonly tenantId: string;
  readonly applicantId: string;
  /** Synthetic customer reference, e.g. "SYN-0001". The simulated bureau keys its reports by it. */
  readonly customerRef: string;
}

/** A credit bureau report. Always labelled simulated; no real provider is ever contacted. */
export interface CreditBureauReport {
  readonly simulated: true;
  /** Name of the simulated provider. */
  readonly provider: string;
  /** Synthetic report reference, e.g. "SIM-CB-0001". */
  readonly reference: string;
  /** ISO 8601 instant the report was produced. */
  readonly producedAt: string;
  readonly fileDepth: BureauFileDepth;
  readonly tradeLines: number;
  readonly creditHistoryYears: number;
  readonly existingDefault: boolean;
  readonly recentMissedPayment: boolean;
  /** Monthly obligations as a decimal string, e.g. "12000.00" (ADR-001 R3). */
  readonly monthlyObligations: string;
}

export interface CreditBureauPort {
  /** Rejects with ServiceUnavailableError when the service is in outage; never resolves in timeout mode until aborted. */
  getReport(request: CreditBureauRequest, options: PortCallOptions): Promise<CreditBureauReport>;
}
