import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Console } from '../api/consoles';
import type { Role } from '../api/roles';
import { AuthenticationRequiredError } from '../errors/domain-error';
import type { Principal, RequestWithPrincipal } from './principal';

export const IS_PUBLIC_KEY = 'access:public';
export const ACCESS_RULE_KEY = 'access:rule';

/** Who may call an endpoint: a session for `console`, with one of `roles`. */
export interface AccessRule {
  readonly console: Console;
  readonly roles: readonly Role[];
}

/** Marks an endpoint as callable without a session. Every other endpoint needs @Access. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

/** Declares the console and roles allowed to call an endpoint (design D3). */
export const Access = (rule: AccessRule): MethodDecorator & ClassDecorator => SetMetadata(ACCESS_RULE_KEY, rule);

/** Injects the signed-in user. Only valid on endpoints behind @Access. */
export const CurrentPrincipal = createParamDecorator((_data: unknown, context: ExecutionContext): Principal => {
  const principal = context.switchToHttp().getRequest<RequestWithPrincipal>().principal;
  if (!principal) {
    throw new AuthenticationRequiredError();
  }
  return principal;
});
