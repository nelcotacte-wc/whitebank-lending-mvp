import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AdminReadModule,
  ApplicationReadModule,
  AuthenticationGuard,
  BookingFlowModule,
  buildDataSourceOptions,
  ConsolesModule,
  DecisionRecheckModule,
  ENTITIES,
  HealthModule,
  OfferFlowModule,
  ReferralReviewModule,
  SimulatedServiceModesModule,
  StaffAuthModule,
  StaffModule,
  SubmitApplicationModule,
} from '@whitebank-lending-mvp/base';
import { AccessGuard, type Clock, CLOCK, ClockModule, ProblemDetailsFilter } from '@whitebank-lending-mvp/core';
import { SimulatedServicesModule } from './adapters';
import { CORE_SIM_ENTITIES, SimulatedCoreModule } from './adapters/core-sim';
import { AdminCreditPolicyController } from './admin/admin-credit-policy.controller';
import { AdminUsersController } from './admin/admin-users.controller';
import { ApplicationsController } from './applications/applications.controller';
import { ClockThrottlerStorage } from './auth/clock-throttler.storage';
import { SignInController } from './auth/sign-in.controller';
import { SignInThrottlerGuard } from './auth/sign-in-throttler.guard';
import { type AppConfig, MODE_CHANGE_THROTTLE, SIGN_IN_THROTTLE } from './config/app-config';
import { AdminHomeController, BackofficeHomeController } from './consoles/console-home.controllers';
import { HealthController } from './health/health.controller';
import { ModeChangeThrottlerGuard } from './simulated-services/mode-change-throttler.guard';
import { SimulatedServiceModesController } from './simulated-services/simulated-service-modes.controller';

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
    // With the controls off the controller is not registered, so its routes answer the standard 404 (design D2).
    const simulationControls = config.simulationControls.enabled ? [SimulatedServiceModesController] : [];
    return {
      module: AppModule,
      imports: [
        ClockModule,
        TypeOrmModule.forRoot({ ...buildDataSourceOptions(config.database), entities: [...ENTITIES, ...CORE_SIM_ENTITIES] }),
        ThrottlerModule.forRootAsync({
          inject: [CLOCK],
          useFactory: (clock: Clock) => ({
            // Each named throttler is applied by its own route guard (sign-in or mode change) and skipped by the other.
            // The address ceiling is listed first, so it counts before the per-account limit.
            throttlers: [SIGN_IN_THROTTLE.address, SIGN_IN_THROTTLE.email, MODE_CHANGE_THROTTLE].map(({ name, limit, ttlMs }) => ({ name, limit, ttl: ttlMs })),
            storage: new ClockThrottlerStorage(clock),
          }),
        }),
        StaffModule,
        StaffAuthModule.register(config.auth),
        ConsolesModule,
        HealthModule,
        servicePorts,
        SubmitApplicationModule.register({ serviceTimeoutMs: config.simulatedServices.timeoutMs, servicePorts }),
        DecisionRecheckModule.register({ serviceTimeoutMs: config.simulatedServices.timeoutMs, servicePorts }),
        corePorts,
        ApplicationReadModule.register({ serviceTimeoutMs: config.simulatedServices.timeoutMs, corePorts }),
        OfferFlowModule.register({ serviceTimeoutMs: config.simulatedServices.timeoutMs, corePorts, servicePorts }),
        ReferralReviewModule,
        BookingFlowModule.register({ serviceTimeoutMs: config.simulatedServices.timeoutMs, corePorts }),
        SimulatedServiceModesModule.register({ switchModule: servicePorts }),
        AdminReadModule,
      ],
      controllers: [HealthController, SignInController, BackofficeHomeController, AdminHomeController, ApplicationsController, AdminUsersController, AdminCreditPolicyController, ...simulationControls],
      providers: [
        SignInThrottlerGuard,
        ModeChangeThrottlerGuard,
        { provide: APP_GUARD, useExisting: AuthenticationGuard },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
      ],
    };
  }
}
