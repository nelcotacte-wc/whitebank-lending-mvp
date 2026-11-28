import { type DynamicModule, Module } from '@nestjs/common';
import { CREDIT_BUREAU_PORT, E_SIGNATURE_PORT, KYC_AML_PORT } from '@whitebank-lending-mvp/contracts';
import { SimulatedCreditBureauAdapter } from './credit-bureau/simulated-credit-bureau.adapter';
import { SimulatedESignatureAdapter } from './e-signature/simulated-e-signature.adapter';
import { SimulatedKycAmlAdapter } from './kyc-aml/simulated-kyc-aml.adapter';
import { type FaultModes, SimulatedServiceFaults } from './simulated-service-faults';

/** Provides the simulated ports and their fault switch. Needs CLOCK provided globally (ClockModule). */
@Module({})
export class SimulatedServicesModule {
  static forRoot(initialModes: FaultModes): DynamicModule {
    return {
      module: SimulatedServicesModule,
      providers: [
        { provide: SimulatedServiceFaults, useValue: new SimulatedServiceFaults(initialModes) },
        { provide: CREDIT_BUREAU_PORT, useClass: SimulatedCreditBureauAdapter },
        { provide: KYC_AML_PORT, useClass: SimulatedKycAmlAdapter },
        { provide: E_SIGNATURE_PORT, useClass: SimulatedESignatureAdapter },
      ],
      exports: [SimulatedServiceFaults, CREDIT_BUREAU_PORT, KYC_AML_PORT, E_SIGNATURE_PORT],
    };
  }
}
