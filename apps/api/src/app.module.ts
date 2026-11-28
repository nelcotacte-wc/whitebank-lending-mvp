import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ApplicationReadModule,
  AuthenticationGuard,
  BookingFlowModule,
  buildDataSourceOptions,
  ConsolesModule,
  ENTITIES,
  HealthModule,
  OfferFlowModule,
  ReferralReviewModule,
  StaffAuthModule,
  StaffModule,
  SubmitApplicationModule,
} from '@whitebank-lending-mvp/base';
import { AccessGuard, type Clock, CLOCK, ClockModule, ProblemDetailsFilter } from '@whitebank-lending-mvp/core';
import { SimulatedServicesModule } from './adapters';
import { CORE_SIM_ENTITIES, SimulatedCoreModule } from './adapters/core-sim';
import { ApplicationsController } from './applications/applications.controller';
import { ClockThrottlerStorage } from './auth/clock-throttler.storage';
import { SignInController } from './auth/sign-in.controller';
import { SignInThrottlerGuard } from './auth/sign-in-throttler.guard';
import { type AppConfig, SIGN_IN_THROTTLE } from './config/app-config';
import { AdminHomeController, BackofficeHomeController } from './consoles/console-home.controllers';
import { HealthController } from './health/health.controller';

/** Composition root. Guards run in order: authentication, then access (design D3). */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    // One fault switch for every simulated service, so a test's setMode always reaches it (design D7).
    const servicePorts = SimulatedServicesModule.forRoot({
      credit_bureau: config.simulatedServices.creditBureauMode,
      kyc_aml: config.simulatedServices.kycAmlMode,
      core_banking: config.simulatedCore.coreBankingMode,
      disbursement: config.simulatedCore.disbursementMode,
      e_signature: config.simulatedServices.eSignatureMode,
    });
    const corePorts = SimulatedCoreModule.register({ servicePorts });
    return {
      module: AppModule,
      imports: [
        ClockModule,
        TypeOrmModule.forRoot({ ...buildDataSourceOptions(config.database), entities: [...ENTITIES, ...CORE_SIM_ENTITIES] }),
        ThrottlerModule.forRootAsync({
          inject: [CLOCK],
          useFactory: (clock: Clock) => ({
            // The address ceiling is listed first, so it counts before the per-account limit.
            throttlers: [SIGN_IN_THROTTLE.address, SIGN_IN_THROTTLE.email].map(({ name, limit, ttlMs }) => ({ name, limit, ttl: ttlMs })),
            storage: new ClockThrottlerStorage(clock),
          }),
        }),
        StaffModule,
        StaffAuthModule.register(config.auth),
        ConsolesModule,
        HealthModule,
        servicePorts,
        SubmitApplicationModule.register({ serviceTimeoutMs: config.simulatedServices.timeoutMs, servicePorts }),
        corePorts,
        ApplicationReadModule.register({ serviceTimeoutMs: config.simulatedServices.timeoutMs, corePorts }),
        OfferFlowModule.register({ serviceTimeoutMs: config.simulatedServices.timeoutMs, corePorts, servicePorts }),
        ReferralReviewModule,
        BookingFlowModule.register({ serviceTimeoutMs: config.simulatedServices.timeoutMs, corePorts }),
      ],
      controllers: [HealthController, SignInController, BackofficeHomeController, AdminHomeController, ApplicationsController],
      providers: [
        SignInThrottlerGuard,
        { provide: APP_GUARD, useExisting: AuthenticationGuard },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
      ],
    };
  }
}
