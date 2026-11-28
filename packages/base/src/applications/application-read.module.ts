import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { ApplicantsModule } from '../applicants/applicants.module';
import { ApplicationLifecycleModule } from '../application-lifecycle/application-lifecycle.module';
import { BookingModule } from '../booking/booking.module';
import { LoanAccountReader } from '../booking/loan-account-reader';
import { DecisioningModule } from '../decisioning/decisioning.module';
import { SERVICE_TIMEOUT_MS } from '../decisioning/service-caller';
import { OffersModule } from '../offers/offers.module';
import { ProductsModule } from '../products/products.module';
import { ReferralReviewModule } from '../referral-review/referral-review.module';
import { RuleSetsModule } from '../rule-sets/rule-sets.module';
import { ScorecardsModule } from '../scorecards/scorecards.module';
import { StaffModule } from '../staff/staff.module';
import { ApplicationReadService } from './application-read.service';
import { ApplicationsModule } from './applications.module';

type PortsModule = NonNullable<ModuleMetadata['imports']>[number];

export interface ApplicationReadModuleOptions {
  /** Per-call deadline for the simulated services (SIM_SERVICE_TIMEOUT_MS). */
  readonly serviceTimeoutMs: number;
  /** The module that provides CORE_BANKING_PORT (the simulated core in apps/api), for the loan account on the case page. */
  readonly corePorts: PortsModule;
}

/**
 * The read side of applications. A module of its own because it needs the case
 * history, and ApplicationLifecycleModule already imports ApplicationsModule,
 * so ApplicationsModule cannot import it back. The core port comes from apps/api,
 * so the app passes it in, as it does for BookingFlowModule.
 */
@Module({})
export class ApplicationReadModule {
  static register(options: ApplicationReadModuleOptions): DynamicModule {
    return {
      module: ApplicationReadModule,
      imports: [
        ApplicationsModule,
        ApplicationLifecycleModule,
        ApplicantsModule,
        BookingModule,
        DecisioningModule,
        OffersModule,
        ProductsModule,
        ReferralReviewModule,
        RuleSetsModule,
        ScorecardsModule,
        StaffModule,
        options.corePorts,
      ],
      providers: [{ provide: SERVICE_TIMEOUT_MS, useValue: options.serviceTimeoutMs }, LoanAccountReader, ApplicationReadService],
      exports: [ApplicationReadService],
    };
  }
}
