import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { ApplicantsModule } from '../applicants/applicants.module';
import { ApplicationLifecycleModule } from '../application-lifecycle/application-lifecycle.module';
import { ApplicationsModule } from '../applications/applications.module';
import { DecisioningModule } from '../decisioning/decisioning.module';
import { SERVICE_TIMEOUT_MS } from '../decisioning/service-caller';
import { ProductsModule } from '../products/products.module';
import { ReferralReviewModule } from '../referral-review/referral-review.module';
import { OfferAcceptanceService } from './offer-acceptance.service';
import { OfferService } from './offer.service';
import { OffersModule } from './offers.module';

type PortsModule = NonNullable<ModuleMetadata['imports']>[number];

export interface OfferFlowModuleOptions {
  /** Per-call deadline for the simulated services (SIM_SERVICE_TIMEOUT_MS). */
  readonly serviceTimeoutMs: number;
  /** The module that provides CORE_BANKING_PORT (the simulated core in apps/api). */
  readonly corePorts: PortsModule;
  /** The module that provides E_SIGNATURE_PORT (the simulated services in apps/api). */
  readonly servicePorts: PortsModule;
}

/**
 * Preparing the offer and recording its acceptance. A module of its own, like SubmitApplicationModule:
 * the ports come from apps/api, so the app passes them in, and ApplicationLifecycleModule imports
 * ApplicationsModule, so nothing here can live in a module they import.
 */
@Module({})
export class OfferFlowModule {
  static register(options: OfferFlowModuleOptions): DynamicModule {
    return {
      module: OfferFlowModule,
      imports: [
        ApplicantsModule,
        ApplicationLifecycleModule,
        ApplicationsModule,
        DecisioningModule,
        OffersModule,
        ProductsModule,
        ReferralReviewModule,
        options.corePorts,
        options.servicePorts,
      ],
      providers: [{ provide: SERVICE_TIMEOUT_MS, useValue: options.serviceTimeoutMs }, OfferService, OfferAcceptanceService],
      exports: [OfferService, OfferAcceptanceService],
    };
  }
}
