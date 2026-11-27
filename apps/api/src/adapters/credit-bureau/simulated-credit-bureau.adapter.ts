import { Inject, Injectable } from '@nestjs/common';
import {
  type CreditBureauPort,
  type CreditBureauReport,
  type CreditBureauRequest,
  type PortCallOptions,
  SIMULATED_CREDIT_BUREAU_PROVIDER,
} from '@whitebank-lending-mvp/contracts';
import { CLOCK, type Clock } from '@whitebank-lending-mvp/core';
import { lookupOwnKey } from '../own-key-lookup';
import { applyFaultMode } from '../simulated-fault';
import { SimulatedServiceFaults } from '../simulated-service-faults';
import { BUREAU_FIXTURES, NO_FILE_FIXTURE } from './fixtures';

/** Simulated credit bureau: a fixed report per customer reference, never a real provider. */
@Injectable()
export class SimulatedCreditBureauAdapter implements CreditBureauPort {
  constructor(
    @Inject(SimulatedServiceFaults) private readonly faults: SimulatedServiceFaults,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async getReport(request: CreditBureauRequest, options: PortCallOptions): Promise<CreditBureauReport> {
    await applyFaultMode(this.faults, 'credit_bureau', options);
    const fixture = lookupOwnKey(BUREAU_FIXTURES, request.customerRef, NO_FILE_FIXTURE);
    return {
      simulated: true,
      provider: SIMULATED_CREDIT_BUREAU_PROVIDER,
      producedAt: this.clock.now().toISOString(),
      ...fixture,
    };
  }
}
