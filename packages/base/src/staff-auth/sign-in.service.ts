import { Inject, Injectable } from '@nestjs/common';
import { canRoleUseConsole, type Console, consoleForRole, type SignInResponse } from '@whitebank-lending-mvp/core';
import { StaffUsersRepository } from '../staff/staff-users.repository';
import { verifyPassword } from './password-hasher';
import { SessionTokenService } from './session-token.service';
import { ConsoleNotAllowedError, InvalidCredentialsError } from './staff-auth.errors';
import { STAFF_AUTH_CONFIG, type StaffAuthConfig } from './staff-auth.config';

export interface SignInCommand {
  readonly email: string;
  readonly password: string;
  readonly console: Console;
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Checks credentials and the console, then issues a session (design D4). */
@Injectable()
export class SignInService {
  constructor(
    private readonly users: StaffUsersRepository,
    private readonly tokens: SessionTokenService,
    @Inject(STAFF_AUTH_CONFIG) private readonly config: StaffAuthConfig,
  ) {}

  async signIn(command: SignInCommand): Promise<SignInResponse> {
    const user = await this.users.findByEmailWithPasswordHash(normaliseEmail(command.email));
    // Always compare, so an unknown email takes as long as a wrong password.
    const passwordMatches = await verifyPassword(command.password, user?.passwordHash);
    if (!user || !user.isActive || !passwordMatches) {
      throw new InvalidCredentialsError();
    }
    if (!canRoleUseConsole(user.role, command.console)) {
      const rightConsole = consoleForRole(user.role);
      throw new ConsoleNotAllowedError(rightConsole, this.config.consoleUrls[rightConsole]);
    }
    const { accessToken, expiresAt } = this.tokens.issue({
      userId: user.id,
      tenantId: user.tenantId,
      role: user.role,
      console: command.console,
    });
    return {
      accessToken,
      expiresAt: expiresAt.toISOString(),
      user: { id: user.id, displayName: user.displayName, role: user.role },
    };
  }
}
