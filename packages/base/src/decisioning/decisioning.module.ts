import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DecisionRecord } from './decision-record.entity';
import { DecisionRecordsRepository } from './decision-records.repository';

@Module({
  imports: [TypeOrmModule.forFeature([DecisionRecord])],
  providers: [DecisionRecordsRepository],
  exports: [TypeOrmModule, DecisionRecordsRepository],
})
export class DecisioningModule {}
