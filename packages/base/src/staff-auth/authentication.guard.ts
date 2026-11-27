import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AuthenticationRequiredError,
  canRoleUseConsole,
  isPublicEndpoint,
  type Principal,
  type RequestWithPrincipal,
} from '@whitebank-lending-mvp/core';
import { StaffUsersRepository } from '../staff/staff-users.repository';
import { SessionTokenService } from './session-token.service';
import { SessionInvalidError } from './staff-auth.errors';

interface BearerRequest extends RequestWithPrincipal {
  headers: Record<string, string | string[] | undefined>;
}

const BEARER = /^Bearer ([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/;

/**
 * First global guard (design D2, D3). Verifies the bearer token, then re-reads
 * the user so a deactivation or role change takes effect at once.
 */
@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: SessionTokenService,
    private readonly users: StaffUsersRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (isPublicEndpoint(this.reflector, context)) {
      return true;
    }
    const request = context.switchToHttp().getRequest<BearerRequest>();
    const header = request.headers.authorization;
    if (header === undefined) {
      throw new AuthenticationRequiredError();
    }
    const token = typeof header === 'string' ? BEARER.exec(header)?.[1] : undefined;
    if (!token) {
      throw new SessionInvalidError();
    }
    const claims = this.tokens.verify(token);
    const user = await this.users.findByIdInTenant(claims.userId, claims.tenantId);
    if (!user || !user.isActive || user.role !== claims.role || !canRoleUseConsole(user.role, claims.console)) {
      throw new SessionInvalidError();
    }
    const principal: Principal = {
      userId: user.id,
      tenantId: user.tenantId,
      displayName: user.displayName,
      role: user.role,
      console: claims.console,
    };
    request.principal = principal;
    return true;
  }
}
