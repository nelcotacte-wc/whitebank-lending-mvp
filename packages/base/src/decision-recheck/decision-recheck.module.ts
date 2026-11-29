import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { ApplicantsModule } from '../applicants/applicants.module';
import { ApplicationLifecycleModule } from '../application-lifecycle/application-lifecycle.module';
import { ApplicationsModule } from '../applications/applications.module';
import { DecisioningModule } from '../decisioning/decisioning.module';
import { SERVICE_TIMEOUT_MS, ServiceCaller } from '../decisioning/service-caller';
import { ProductsModule } from '../products/products.module';
import { RuleSetsModule } from '../rule-sets/rule-sets.module';
import { ScorecardsModule } from '../scorecards/scorecards.module';
import { DecisionRecheckService } from './decision-recheck.service';

export interface DecisionRecheckModuleOptions {
  /** Per-call deadline for the simulated services (SIM_SERVICE_TIMEOUT_MS). */
  readonly serviceTimeoutMs: number;
  /** The module that provides CREDIT_BUREAU_PORT and KYC_AML_PORT (the simulated adapters in apps/api). */
  readonly servicePorts: NonNullable<ModuleMetadata['imports']>[number];
}

/**
 * The re-check flow (AIM-27). A module of its own, like SubmitApplicationModule: the ports come from apps/api,
 * so the app passes them in, and ApplicationLifecycleModule imports ApplicationsModule, so nothing here can
 * live in a module they import.
 */
@Module({})
export class DecisionRecheckModule {
  static register(options: DecisionRecheckModuleOptions): DynamicModule {
    return {
      module: DecisionRecheckModule,
      imports: [
        ApplicantsModule,
        ApplicationLifecycleModule,
        ApplicationsModule,
        DecisioningModule,
        ProductsModule,
        RuleSetsModule,
        ScorecardsModule,
        options.servicePorts,
      ],
      providers: [{ provide: SERVICE_TIMEOUT_MS, useValue: options.serviceTimeoutMs }, ServiceCaller, DecisionRecheckService],
      exports: [DecisionRecheckService],
    };
  }
}
