import { type DynamicModule, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { StaffModule } from '../staff/staff.module';
import { AuthenticationGuard } from './authentication.guard';
import { SessionTokenService } from './session-token.service';
import { SignInService } from './sign-in.service';
import { STAFF_AUTH_CONFIG, type StaffAuthConfig } from './staff-auth.config';

/** Sign-in, session tokens and the authentication guard. Needs CLOCK provided globally. */
@Module({})
export class StaffAuthModule {
  static register(config: StaffAuthConfig): DynamicModule {
    return {
      module: StaffAuthModule,
      imports: [
        StaffModule,
        JwtModule.register({
          secret: config.jwtSecret,
          signOptions: { algorithm: 'HS256' },
          verifyOptions: { algorithms: ['HS256'] },
        }),
      ],
      providers: [{ provide: STAFF_AUTH_CONFIG, useValue: config }, SessionTokenService, SignInService, AuthenticationGuard],
      exports: [SignInService, AuthenticationGuard, SessionTokenService],
    };
  }
}
