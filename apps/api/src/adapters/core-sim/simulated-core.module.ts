import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { CORE_BANKING_PORT, DISBURSEMENT_PORT } from '@whitebank-lending-mvp/contracts';
import { SimulatedCoreBankingAdapter } from '../core-banking/simulated-core-banking.adapter';
import { SimulatedDisbursementAdapter } from '../disbursement/simulated-disbursement.adapter';

export interface SimulatedCoreModuleOptions {
  /** The module that provides the one `SimulatedServiceFaults` (SimulatedServicesModule). */
  readonly servicePorts: NonNullable<ModuleMetadata['imports']>[number];
}

/**
 * The simulated core banking and disbursement services behind their ports. It takes
 * `SimulatedServiceFaults` from the services module the app passes in instead of making its
 * own, so a test's `setMode` always reaches it (design D7). The database connection and the
 * clock are global.
 */
@Module({})
export class SimulatedCoreModule {
  static register(options: SimulatedCoreModuleOptions): DynamicModule {
    return {
      module: SimulatedCoreModule,
      imports: [options.servicePorts],
      providers: [
        { provide: CORE_BANKING_PORT, useClass: SimulatedCoreBankingAdapter },
        { provide: DISBURSEMENT_PORT, useClass: SimulatedDisbursementAdapter },
      ],
      exports: [CORE_BANKING_PORT, DISBURSEMENT_PORT],
    };
  }
}
