import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { RuleSetsModule } from '../rule-sets/rule-sets.module';
import { ScorecardsModule } from '../scorecards/scorecards.module';
import { StaffModule } from '../staff/staff.module';
import { AdminReadService } from './admin-read.service';

/** The admin console's read-only users and credit policy views (AIM-35). */
@Module({
  imports: [StaffModule, ProductsModule, RuleSetsModule, ScorecardsModule],
  providers: [AdminReadService],
  exports: [AdminReadService],
})
export class AdminReadModule {}
