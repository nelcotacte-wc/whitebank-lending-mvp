import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { ApplicantsModule } from '../applicants/applicants.module';
import { ApplicationLifecycleModule } from '../application-lifecycle/application-lifecycle.module';
import { DecisioningModule } from '../decisioning/decisioning.module';
import { SERVICE_TIMEOUT_MS, ServiceCaller } from '../decisioning/service-caller';
import { ProductsModule } from '../products/products.module';
import { RuleSetsModule } from '../rule-sets/rule-sets.module';
import { ScorecardsModule } from '../scorecards/scorecards.module';
import { ApplicationsModule } from './applications.module';
import { SubmitApplicationService } from './submit-application.service';

export interface SubmitApplicationModuleOptions {
  /** Per-call deadline for the simulated services (SIM_SERVICE_TIMEOUT_MS). */
  readonly serviceTimeoutMs: number;
  /** The module that provides CREDIT_BUREAU_PORT and KYC_AML_PORT (the simulated adapters in apps/api). */
  readonly servicePorts: NonNullable<ModuleMetadata['imports']>[number];
}

/**
 * The submit flow. It is its own module, not part of ApplicationsModule,
 * because ApplicationLifecycleModule imports ApplicationsModule and the submit
 * service needs ApplicationLifecycle: putting both in one would be a circular
 * module import. The ports come from apps/api, so the app passes them in.
 */
@Module({})
export class SubmitApplicationModule {
  static register(options: SubmitApplicationModuleOptions): DynamicModule {
    return {
      module: SubmitApplicationModule,
      imports: [
        ApplicationsModule,
        ApplicationLifecycleModule,
        DecisioningModule,
        ScorecardsModule,
        ProductsModule,
        RuleSetsModule,
        ApplicantsModule,
        options.servicePorts,
      ],
      providers: [{ provide: SERVICE_TIMEOUT_MS, useValue: options.serviceTimeoutMs }, ServiceCaller, SubmitApplicationService],
      exports: [SubmitApplicationService],
    };
  }
}
