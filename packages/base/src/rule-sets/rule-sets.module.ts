import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RuleSet } from './rule-set.entity';

@Module({
  imports: [TypeOrmModule.forFeature([RuleSet])],
  exports: [TypeOrmModule],
})
export class RuleSetsModule {}
