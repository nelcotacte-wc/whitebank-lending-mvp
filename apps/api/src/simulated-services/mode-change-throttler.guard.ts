import { type ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail, type ThrottlerRequest } from '@nestjs/throttler';
import { type RequestWithPrincipal, TooManyModeChangesError } from '@whitebank-lending-mvp/core';
import { MODE_CHANGE_THROTTLE } from '../config/app-config';

interface ResponseLike {
  setHeader?(name: string, value: string): unknown;
}

interface ModeChangeRequestLike extends RequestWithPrincipal {
  ip?: string;
}

/**
 * Rate-limits mode changes with the `mode_change` throttler: 10 per signed-in administrator per 60 seconds
 * (design D10). It is a route guard, so it runs after the global authentication and access guards (a request
 * they refuse is not counted) and before the body is validated (an over-limit request with an invalid body
 * is still a 429). Only `mode_change` applies here; the sign-in throttlers belong to SignInThrottlerGuard.
 */
@Injectable()
export class ModeChangeThrottlerGuard extends ThrottlerGuard {
  /** The administrator's user id from the session, never anything the client sends. The address is only a fallback that should not occur after authentication. */
  protected override getTracker(request: ModeChangeRequestLike): Promise<string> {
    const userId = request.principal?.userId;
    return Promise.resolve(userId === undefined ? `ip:${request.ip ?? 'unknown'}` : `user:${userId}`);
  }

  protected override handleRequest(props: ThrottlerRequest): Promise<boolean> {
    if (props.throttler.name !== MODE_CHANGE_THROTTLE.name) {
      return Promise.resolve(true);
    }
    return super.handleRequest(props);
  }

  /** Throws the problem's own error, so the response is TOO_MANY_MODE_CHANGES (not the sign-in code) with a plain `Retry-After`. */
  protected override throwThrottlingException(context: ExecutionContext, detail: ThrottlerLimitDetail): Promise<void> {
    const retryAfterSeconds = Math.max(1, detail.timeToBlockExpire);
    context.switchToHttp().getResponse<ResponseLike>().setHeader?.('Retry-After', String(retryAfterSeconds));
    return Promise.reject(new TooManyModeChangesError(retryAfterSeconds));
  }

  /** Writes no throttler header: `X-RateLimit-*` would tell a script how many changes are left, and the plain `Retry-After` is set above. */
  protected override setResponseHeader(): void {
    // Intentionally empty.
  }
}
