import { Inject, Injectable } from '@nestjs/common';
import {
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
} from '@whitebank-lending-mvp/contracts';
import { CLOCK, type Clock, type SimulatedServiceKey } from '@whitebank-lending-mvp/core';
import type { BureauOutcome, KycAmlOutcome, ServiceOutcome, Unavailable } from './engine/types';
import { callWithDeadline } from './port-deadline';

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
    const [creditBureau, kycAml] = await Promise.all([
      this.callOne('credit_bureau', request),
      this.callOne('kyc_aml', request),
    ]);
    return { creditBureau, kycAml };
  }

  /**
   * Calls one service with the deadline and the unavailable labelling every call shares. {@link callBoth} is two
   * of these in parallel; a re-check (AIM-27) makes one, and the other service is not called.
   */
  callOne(service: 'credit_bureau', request: ServiceCallRequest): Promise<BureauOutcome>;
  callOne(service: 'kyc_aml', request: ServiceCallRequest): Promise<KycAmlOutcome>;
  callOne(service: SimulatedServiceKey, request: ServiceCallRequest): Promise<BureauOutcome | KycAmlOutcome>;
  callOne(service: SimulatedServiceKey, request: ServiceCallRequest): Promise<BureauOutcome | KycAmlOutcome> {
    if (service === 'credit_bureau') {
      const bureauRequest: CreditBureauRequest = { ...request };
      return this.call(SIMULATED_CREDIT_BUREAU_PROVIDER, (options) => this.creditBureau.getReport(bureauRequest, options));
    }
    const kycRequest: KycAmlRequest = { ...request };
    return this.call(SIMULATED_KYC_AML_PROVIDER, (options) => this.kycAml.screen(kycRequest, options));
  }

  private async call<T>(provider: string, invoke: (options: PortCallOptions) => Promise<T>): Promise<ServiceOutcome<T>> {
    const outcome = await callWithDeadline(this.timeoutMs, invoke);
    return outcome.status === 'available' ? outcome : this.unavailable(provider, outcome.cause);
  }

  private unavailable(provider: string, cause: ServiceUnavailableCause): Unavailable {
    return { status: 'unavailable', cause, simulated: true, provider, at: this.clock.now().toISOString() };
  }
}
