import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticationRequiredError, RoleNotAllowedError } from '../errors/domain-error';
import { ACCESS_RULE_KEY, type AccessRule, IS_PUBLIC_KEY } from './access.decorators';
import type { RequestWithPrincipal } from './principal';

export function isPublicEndpoint(reflector: Reflector, context: ExecutionContext): boolean {
  return reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]) === true;
}

export function accessRuleOf(reflector: Reflector, context: ExecutionContext): AccessRule | undefined {
  return reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE_KEY, [context.getHandler(), context.getClass()]);
}

/**
 * Role check for every endpoint, deny by default (design D3). Runs after the
 * authentication guard. An endpoint with neither @Public nor @Access is refused.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (isPublicEndpoint(this.reflector, context)) {
      return true;
    }
    const principal = context.switchToHttp().getRequest<RequestWithPrincipal>().principal;
    if (!principal) {
      throw new AuthenticationRequiredError();
    }
    const rule = accessRuleOf(this.reflector, context);
    if (!rule || rule.console !== principal.console || !rule.roles.includes(principal.role)) {
      throw new RoleNotAllowedError(principal.role);
    }
    return true;
  }
}
