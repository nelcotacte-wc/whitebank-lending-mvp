import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';
import { normaliseEmail } from '@whitebank-lending-mvp/base';
import { SIGN_IN_THROTTLE } from '../config/app-config';

interface SignInRequestLike {
  body?: { email?: unknown };
  ip?: string;
}

const RETRY_AFTER = 'retry-after';

/**
 * Rate-limits sign-in with two named throttlers (design D5, D13):
 * - `address` allows 60 attempts per network address across all emails, so
 *   trying many different emails cannot exhaust the API. Every sign-in reaches
 *   the API from a console's server, so this is one shared ceiling per console.
 * - `email` allows 5 attempts per normalised email, so a guesser cannot hammer
 *   one account, while other accounts are left alone.
 * Both run in this guard, before the password is checked.
 */
@Injectable()
export class SignInThrottlerGuard extends ThrottlerGuard {
  /** The `email` throttler's tracker. A request without a usable email falls back to the address; it fails validation anyway. */
  protected override getTracker(request: SignInRequestLike): Promise<string> {
    const email = request.body?.email;
    if (typeof email === 'string' && email.trim() !== '') {
      return Promise.resolve(`email:${normaliseEmail(email)}`);
    }
    return Promise.resolve(addressTracker(request));
  }

  /** Applies only the two sign-in throttlers; any other named throttler (for example `mode_change`) belongs to its own guard. */
  protected override handleRequest(props: ThrottlerRequest): Promise<boolean> {
    if (props.throttler.name !== SIGN_IN_THROTTLE.address.name && props.throttler.name !== SIGN_IN_THROTTLE.email.name) {
      return Promise.resolve(true);
    }
    if (props.throttler.name === SIGN_IN_THROTTLE.address.name) {
      return super.handleRequest({ ...props, getTracker: (request: SignInRequestLike) => Promise.resolve(addressTracker(request)) });
    }
    return super.handleRequest(props);
  }

  /**
   * Passes only a plain `Retry-After` through. A named throttler sends
   * `Retry-After-<name>`, which clients do not read, and the `X-RateLimit-*`
   * headers would tell a guesser how many attempts are left.
   */
  protected override setResponseHeader(response: Record<string, unknown>, name: string, value: string | number): void {
    const lower = name.toLowerCase();
    if (lower === RETRY_AFTER || lower.startsWith(`${RETRY_AFTER}-`)) {
      super.setResponseHeader(response, 'Retry-After', value);
    }
  }
}

function addressTracker(request: SignInRequestLike): string {
  return `ip:${request.ip ?? 'unknown'}`;
}
