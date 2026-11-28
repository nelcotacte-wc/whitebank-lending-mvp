import type { PortCallOptions } from './service-unavailable.error';
import type { SimulatedResult } from './simulated-result';

/** Injection token for the core banking port. */
export const CORE_BANKING_PORT = Symbol('CoreBankingPort');

/** Amounts and rates are decimal strings, e.g. "120000.00" and "1.6" (ADR-001 R3). */
export interface CreateLoanAccountRequest {
  /** UUID of the tenant. */
  readonly tenantId: string;
  /** UUID the caller keeps across retries of the same booking. */
  readonly idempotencyKey: string;
  /** The caller's own reference for the case, 1 to 64 visible ASCII characters (no spaces or control characters). The core allows one account per reference. */
  readonly externalReference: string;
  /** Opaque reference to the borrower, 1 to 64 visible ASCII characters (no spaces or control characters). The core does not interpret it. */
  readonly borrowerReference: string;
  readonly principal: string;
  readonly tenorMonths: number;
  readonly monthlyAddOnRatePercent: string;
  readonly processingFeeRatePercent: string;
}

/**
 * The terms of a quote: the same four fields a booking is priced from, and nothing else. A quote reads
 * no tenant data and stores nothing, so it has no tenant, key or references. Amounts and rates are
 * decimal strings (ADR-001 R3).
 */
export interface LoanQuoteRequest {
  readonly principal: string;
  readonly tenorMonths: number;
  readonly monthlyAddOnRatePercent: string;
  readonly processingFeeRatePercent: string;
}

/** One instalment of the repayment schedule. Dates are YYYY-MM-DD; amounts are decimal strings. */
export interface ScheduleLine {
  readonly instalmentNumber: number;
  readonly dueDate: string;
  readonly instalment: string;
  readonly principalPart: string;
  readonly interestPart: string;
}

/** A loan account held by the simulated core. `reference` is the account number. */
export interface LoanAccount extends SimulatedResult {
  readonly accountNumber: string;
  readonly externalReference: string;
  readonly borrowerReference: string;
  readonly principal: string;
  readonly tenorMonths: number;
  readonly monthlyAddOnRatePercent: string;
  readonly processingFeeRatePercent: string;
  readonly interest: string;
  readonly totalOfPayments: string;
  readonly processingFee: string;
  /** YYYY-MM-DD, the booking date in Asia/Manila. */
  readonly valueDate: string;
  /** YYYY-MM-DD. */
  readonly maturityDate: string;
  /** ISO 8601 instant. */
  readonly createdAt: string;
  readonly schedule: readonly ScheduleLine[];
}

/**
 * What the core would book for the given terms today. `reference` is the quote reference, "SIM-QT-" plus
 * 16 hex characters derived from the terms and the value date: the same terms on the same day give the
 * same reference. It is a label, not a key; nothing looks it up. Interest, total, fee, dates and lines
 * equal those of an account booked from the same terms on the same day.
 */
export interface LoanQuote extends SimulatedResult {
  readonly principal: string;
  readonly tenorMonths: number;
  readonly monthlyAddOnRatePercent: string;
  readonly processingFeeRatePercent: string;
  readonly interest: string;
  readonly totalOfPayments: string;
  readonly processingFee: string;
  /** YYYY-MM-DD, today in Asia/Manila: the date a booking made now would carry. */
  readonly valueDate: string;
  /** YYYY-MM-DD. */
  readonly maturityDate: string;
  readonly schedule: readonly ScheduleLine[];
}

export interface CoreBankingPort {
  /**
   * Prices the terms without booking anything: no account, no ledger row, no idempotency key. Rejects
   * with ServiceRejectedError (INVALID_REQUEST naming the fields) for bad terms, or ServiceUnavailableError
   * when the service is in outage; in timeout mode, and in timeout-after-commit mode (nothing to commit),
   * it never resolves until aborted.
   */
  quote(request: LoanQuoteRequest, options?: PortCallOptions): Promise<LoanQuote>;

  /**
   * Opens a loan account and its schedule. The same key and request returns the same account.
   * Rejects with ServiceRejectedError, or ServiceUnavailableError when the service is in outage;
   * in timeout mode it never resolves until aborted.
   */
  createLoanAccount(request: CreateLoanAccountRequest, options?: PortCallOptions): Promise<LoanAccount>;

  /**
   * Returns the account with its lines in instalment order, or null for an unknown account, another
   * tenant's, or an account number that is not a string of 1 to 64 visible ASCII characters (no
   * spaces or control characters). Named find... because it returns null where a get... would throw.
   */
  findLoanAccount(
    query: { readonly tenantId: string; readonly accountNumber: string },
    options?: PortCallOptions,
  ): Promise<LoanAccount | null>;
}
