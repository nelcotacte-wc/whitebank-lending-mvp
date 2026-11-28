import { Module } from '@nestjs/common';
import { ApplicantsModule } from '../applicants/applicants.module';
import { ApplicationLifecycleModule } from '../application-lifecycle/application-lifecycle.module';
import { BookingModule } from '../booking/booking.module';
import { DecisioningModule } from '../decisioning/decisioning.module';
import { OffersModule } from '../offers/offers.module';
import { ProductsModule } from '../products/products.module';
import { ReferralReviewModule } from '../referral-review/referral-review.module';
import { RuleSetsModule } from '../rule-sets/rule-sets.module';
import { ScorecardsModule } from '../scorecards/scorecards.module';
import { StaffModule } from '../staff/staff.module';
import { ApplicationReadService } from './application-read.service';
import { ApplicationsModule } from './applications.module';

/**
 * The read side of applications. A module of its own because it needs the case
 * history, and ApplicationLifecycleModule already imports ApplicationsModule,
 * so ApplicationsModule cannot import it back.
 */
@Module({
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
  ],
  providers: [ApplicationReadService],
  exports: [ApplicationReadService],
})
export class ApplicationReadModule {}
