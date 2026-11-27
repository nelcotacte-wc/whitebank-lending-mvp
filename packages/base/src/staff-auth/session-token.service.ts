import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { type Clock, CLOCK, type Console, CONSOLES, isRole, MAX_SESSION_MINUTES, type Role } from '@whitebank-lending-mvp/core';
import { SessionExpiredError, SessionInvalidError } from './staff-auth.errors';
import { STAFF_AUTH_CONFIG, type StaffAuthConfig } from './staff-auth.config';

export const TOKEN_ISSUER = 'whitebank-lending-api';
const AUDIENCE_PREFIX = 'whitebank-';

export function audienceFor(console: Console): string {
  return `${AUDIENCE_PREFIX}${console}`;
}

const ACCEPTED_AUDIENCES: [string, ...string[]] = [audienceFor('backoffice'), audienceFor('admin')];

/** What a verified session token says. No name, email or other personal data. */
export interface SessionClaims {
  readonly userId: string;
  readonly tenantId: string;
  readonly role: Role;
  readonly console: Console;
}

export interface IssuedToken {
  readonly accessToken: string;
  readonly expiresAt: Date;
}

interface TokenPayload {
  sub?: unknown;
  tid?: unknown;
  role?: unknown;
  aud?: unknown;
  iat?: unknown;
  exp?: unknown;
}

const MAX_LIFETIME_SECONDS = MAX_SESSION_MINUTES * 60;

/** Signs and verifies session JWTs (design D2): HS256 only, pinned issuer and audiences. */
@Injectable()
export class SessionTokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(STAFF_AUTH_CONFIG) private readonly config: StaffAuthConfig,
  ) {}

  issue(claims: SessionClaims): IssuedToken {
    const issuedAt = this.nowInSeconds();
    const lifetimeSeconds = this.config.sessionTtlMinutes * 60;
    const accessToken = this.jwt.sign(
      { sub: claims.userId, tid: claims.tenantId, role: claims.role, iat: issuedAt },
      { algorithm: 'HS256', expiresIn: lifetimeSeconds, issuer: TOKEN_ISSUER, audience: audienceFor(claims.console) },
    );
    return { accessToken, expiresAt: new Date((issuedAt + lifetimeSeconds) * 1000) };
  }

  /** Throws SessionExpiredError or SessionInvalidError; never returns unverified claims. */
  verify(token: string): SessionClaims {
    const payload = this.verifySignature(token);
    const console = CONSOLES.find((candidate) => payload.aud === audienceFor(candidate));
    if (!hasValidLifetime(payload)) {
      throw new SessionInvalidError();
    }
    if (typeof payload.sub !== 'string' || typeof payload.tid !== 'string' || !isRole(payload.role) || !console) {
      throw new SessionInvalidError();
    }
    return { userId: payload.sub, tenantId: payload.tid, role: payload.role, console };
  }

  private verifySignature(token: string): TokenPayload {
    try {
      return this.jwt.verify<TokenPayload>(token, {
        algorithms: ['HS256'],
        issuer: TOKEN_ISSUER,
        audience: ACCEPTED_AUDIENCES,
        clockTimestamp: this.nowInSeconds(),
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw new SessionExpiredError();
      }
      throw new SessionInvalidError({ cause: error });
    }
  }

  private nowInSeconds(): number {
    return Math.floor(this.clock.now().getTime() / 1000);
  }
}

/** A token must carry a numeric exp no more than 60 minutes after its iat (design D13). */
function hasValidLifetime(payload: TokenPayload): boolean {
  const { iat, exp } = payload;
  return typeof iat === 'number' && typeof exp === 'number' && exp > iat && exp - iat <= MAX_LIFETIME_SECONDS;
}
