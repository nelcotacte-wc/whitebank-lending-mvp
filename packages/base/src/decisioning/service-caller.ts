import { Inject, Injectable } from '@nestjs/common';
import {
  abortReason,
  CREDIT_BUREAU_PORT,
  type CreditBureauPort,
  type CreditBureauRequest,
  KYC_AML_PORT,
  type KycAmlPort,
  type KycAmlRequest,
  type PortCallOptions,
  SIMULATED_CREDIT_BUREAU_PROVIDER,
  SIMULATED_KYC_AML_PROVIDER,
  type ServiceUnavailableCause,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import { CLOCK, type Clock } from '@whitebank-lending-mvp/core';
import type { BureauOutcome, KycAmlOutcome, ServiceOutcome, Unavailable } from './engine/types';

/** Injection token for the per-call deadline in milliseconds (SIM_SERVICE_TIMEOUT_MS). */
export const SERVICE_TIMEOUT_MS = Symbol('ServiceTimeoutMs');

export interface ServiceCallResults {
  readonly creditBureau: BureauOutcome;
  readonly kycAml: KycAmlOutcome;
}

export interface ServiceCallRequest {
  readonly tenantId: string;
  readonly applicantId: string;
  readonly customerRef: string;
}

/**
 * Calls the credit bureau and KYC/AML ports in parallel, each against its own
 * `AbortSignal.timeout`, and turns an abort or a ServiceUnavailableError into
 * `Unavailable(cause)`, labelled simulated with its provider and the Clock's
 * time (design D6). The deadline is the caller's, so it holds even for a port
 * that ignores the signal. Both calls run together, so the worst case is one
 * timeout, not two. Any other error is a bug and is thrown.
 */
@Injectable()
export class ServiceCaller {
  constructor(
    @Inject(CREDIT_BUREAU_PORT) private readonly creditBureau: CreditBureauPort,
    @Inject(KYC_AML_PORT) private readonly kycAml: KycAmlPort,
    @Inject(SERVICE_TIMEOUT_MS) private readonly timeoutMs: number,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async callBoth(request: ServiceCallRequest): Promise<ServiceCallResults> {
    const bureauRequest: CreditBureauRequest = { ...request };
    const kycRequest: KycAmlRequest = { ...request };
    const [creditBureau, kycAml] = await Promise.all([
      this.call(SIMULATED_CREDIT_BUREAU_PROVIDER, (options) => this.creditBureau.getReport(bureauRequest, options)),
      this.call(SIMULATED_KYC_AML_PROVIDER, (options) => this.kycAml.screen(kycRequest, options)),
    ]);
    return { creditBureau, kycAml };
  }

  private async call<T>(provider: string, invoke: (options: PortCallOptions) => Promise<T>): Promise<ServiceOutcome<T>> {
    const signal = AbortSignal.timeout(this.timeoutMs);
    try {
      const result = await Promise.race([invoke({ signal }), rejectOnAbort(signal)]);
      return { status: 'available', result };
    } catch (error) {
      if (error instanceof ServiceUnavailableError) {
        return this.unavailable(provider, error.cause);
      }
      if (signal.aborted) {
        return this.unavailable(provider, 'timeout');
      }
      throw error;
    }
  }

  private unavailable(provider: string, cause: ServiceUnavailableCause): Unavailable {
    return { status: 'unavailable', cause, simulated: true, provider, at: this.clock.now().toISOString() };
  }
}

/** Rejects when the signal aborts; never resolves. The listener lives only as long as the signal. */
function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    signal.addEventListener('abort', () => reject(abortReason(signal)), { once: true });
  });
}
