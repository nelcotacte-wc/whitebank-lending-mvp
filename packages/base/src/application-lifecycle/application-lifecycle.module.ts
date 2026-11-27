import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationsModule } from '../applications/applications.module';
import { ApplicationLifecycle } from './application-lifecycle';
import { CaseEvent } from './case-event.entity';
import { CaseEventsRepository } from './case-events.repository';

@Module({
  imports: [TypeOrmModule.forFeature([CaseEvent]), ApplicationsModule],
  providers: [CaseEventsRepository, ApplicationLifecycle],
  exports: [TypeOrmModule, CaseEventsRepository, ApplicationLifecycle],
})
export class ApplicationLifecycleModule {}
