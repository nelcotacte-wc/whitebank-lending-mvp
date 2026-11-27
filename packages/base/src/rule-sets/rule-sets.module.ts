import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RuleSet } from './rule-set.entity';
import { RuleSetsRepository } from './rule-sets.repository';

@Module({
  imports: [TypeOrmModule.forFeature([RuleSet])],
  providers: [RuleSetsRepository],
  exports: [TypeOrmModule, RuleSetsRepository],
})
export class RuleSetsModule {}
