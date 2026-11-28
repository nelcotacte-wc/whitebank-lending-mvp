import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationLifecycleModule } from '../application-lifecycle/application-lifecycle.module';
import { ApplicationsModule } from '../applications/applications.module';
import { DecisioningModule } from '../decisioning/decisioning.module';
import { ProductsModule } from '../products/products.module';
import { ApprovalDecision } from './approval-decision.entity';
import { ApprovalDecisionsRepository } from './approval-decisions.repository';
import { ApproverDecisionService } from './approver-decision.service';
import { Recommendation } from './recommendation.entity';
import { RecommendationService } from './recommendation.service';
import { RecommendationsRepository } from './recommendations.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([Recommendation, ApprovalDecision]),
    ApplicationsModule,
    ApplicationLifecycleModule,
    DecisioningModule,
    ProductsModule,
  ],
  providers: [RecommendationsRepository, ApprovalDecisionsRepository, RecommendationService, ApproverDecisionService],
  exports: [TypeOrmModule, RecommendationsRepository, ApprovalDecisionsRepository, RecommendationService, ApproverDecisionService],
})
export class ReferralReviewModule {}
