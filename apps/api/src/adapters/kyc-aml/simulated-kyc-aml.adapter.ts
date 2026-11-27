import { Inject, Injectable } from '@nestjs/common';
import {
  type KycAmlPort,
  type KycAmlRequest,
  type KycAmlResult,
  type PortCallOptions,
  SIMULATED_KYC_AML_PROVIDER,
} from '@whitebank-lending-mvp/contracts';
import { CLOCK, type Clock } from '@whitebank-lending-mvp/core';
import { lookupOwnKey } from '../own-key-lookup';
import { applyFaultMode } from '../simulated-fault';
import { SimulatedServiceFaults } from '../simulated-service-faults';
import { KYC_AML_FIXTURES, UNKNOWN_APPLICANT_FIXTURE } from './fixtures';

/** Simulated KYC/AML screening: a fixed result per customer reference, never a real provider or watchlist. */
@Injectable()
export class SimulatedKycAmlAdapter implements KycAmlPort {
  constructor(
    @Inject(SimulatedServiceFaults) private readonly faults: SimulatedServiceFaults,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async screen(request: KycAmlRequest, options: PortCallOptions): Promise<KycAmlResult> {
    await applyFaultMode(this.faults, 'kyc_aml', options);
    const fixture = lookupOwnKey(KYC_AML_FIXTURES, request.customerRef, UNKNOWN_APPLICANT_FIXTURE);
    return {
      simulated: true,
      provider: SIMULATED_KYC_AML_PROVIDER,
      producedAt: this.clock.now().toISOString(),
      ...fixture,
    };
  }
}
