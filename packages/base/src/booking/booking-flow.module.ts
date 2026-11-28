import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { ApplicationLifecycleModule } from '../application-lifecycle/application-lifecycle.module';
import { ApplicationsModule } from '../applications/applications.module';
import { SERVICE_TIMEOUT_MS } from '../decisioning/service-caller';
import { OffersModule } from '../offers/offers.module';
import { BookingModule } from './booking.module';
import { CheckBookingService } from './check-booking.service';
import { CoreBookingCall } from './core-booking-call';
import { PayoutStep } from './payout-step';
import { SubmitBookingService } from './submit-booking.service';

type PortsModule = NonNullable<ModuleMetadata['imports']>[number];

export interface BookingFlowModuleOptions {
  /** Per-call deadline for the simulated services (SIM_SERVICE_TIMEOUT_MS). */
  readonly serviceTimeoutMs: number;
  /** The module that provides CORE_BANKING_PORT and DISBURSEMENT_PORT (the simulated core in apps/api). */
  readonly corePorts: PortsModule;
}

/**
 * The booking actions: submit, the check with the payout after it, and (group 6) the retries. A module of its
 * own, like OfferFlowModule: the ports come from apps/api, so the app passes them in, and
 * ApplicationLifecycleModule imports ApplicationsModule, so nothing here can live in a module they import.
 */
@Module({})
export class BookingFlowModule {
  static register(options: BookingFlowModuleOptions): DynamicModule {
    return {
      module: BookingFlowModule,
      imports: [ApplicationLifecycleModule, ApplicationsModule, BookingModule, OffersModule, options.corePorts],
      providers: [
        { provide: SERVICE_TIMEOUT_MS, useValue: options.serviceTimeoutMs },
        CoreBookingCall,
        PayoutStep,
        SubmitBookingService,
        CheckBookingService,
      ],
      exports: [SubmitBookingService, CheckBookingService, CoreBookingCall, PayoutStep],
    };
  }
}
