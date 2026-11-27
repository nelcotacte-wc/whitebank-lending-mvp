import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationConsent } from './application-consent.entity';
import { ApplicationConsentsRepository } from './application-consents.repository';
import { Application } from './application.entity';
import { ApplicationsRepository } from './applications.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Application, ApplicationConsent])],
  providers: [ApplicationsRepository, ApplicationConsentsRepository],
  exports: [TypeOrmModule, ApplicationsRepository, ApplicationConsentsRepository],
})
export class ApplicationsModule {}
