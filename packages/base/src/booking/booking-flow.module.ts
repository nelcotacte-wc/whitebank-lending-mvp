import { Module } from '@nestjs/common';
import { ApplicationLifecycleModule } from '../application-lifecycle/application-lifecycle.module';
import { ApplicationsModule } from '../applications/applications.module';
import { OffersModule } from '../offers/offers.module';
import { BookingModule } from './booking.module';
import { SubmitBookingService } from './submit-booking.service';

/**
 * The booking actions. A module of its own, like OfferFlowModule: ApplicationLifecycleModule imports
 * ApplicationsModule, so nothing here can live in a module they import. The check and the retries
 * (group 5 onward) join it and bring their simulated-service ports with them.
 */
@Module({
  imports: [ApplicationLifecycleModule, ApplicationsModule, BookingModule, OffersModule],
  providers: [SubmitBookingService],
  exports: [SubmitBookingService],
})
export class BookingFlowModule {}
