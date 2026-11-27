import { JwtService } from '@nestjs/jwt';
import type { Clock } from '@whitebank-lending-mvp/core';
import { SessionTokenService, TOKEN_ISSUER } from './session-token.service';
import { SessionExpiredError, SessionInvalidError } from './staff-auth.errors';

const SECRET = 'test-secret-that-is-at-least-32-characters';
const claims = {
  userId: 'a1000000-0000-4000-8000-000000000101',
  tenantId: 'a1000000-0000-4000-8000-000000000001',
  role: 'loan_officer',
  console: 'backoffice',
} as const;

class FakeClock implements Clock {
  constructor(private current: Date) {}
  now(): Date {
    return this.current;
  }
  advanceMinutes(minutes: number): void {
    this.current = new Date(this.current.getTime() + minutes * 60_000);
  }
}

function serviceWith(clock: Clock, secret = SECRET): SessionTokenService {
  return new SessionTokenService(new JwtService({ secret }), clock, {
    jwtSecret: secret,
    sessionTtlMinutes: 30,
    consoleUrls: { backoffice: 'http://localhost:3001', admin: 'http://localhost:3002' },
  });
}

function decodePayload(token: string): Record<string, unknown> {
  const part = token.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
}

describe('SessionTokenService', () => {
  const start = new Date('2026-11-27T08:00:00Z');

  it('issues an HS256 token with only ids, role, console audience, issuer and times', () => {
    const { accessToken, expiresAt } = serviceWith(new FakeClock(start)).issue(claims);

    expect(JSON.parse(Buffer.from(accessToken.split('.')[0] ?? '', 'base64url').toString('utf8'))).toEqual({
      alg: 'HS256',
      typ: 'JWT',
    });
    expect(decodePayload(accessToken)).toEqual({
      sub: claims.userId,
      tid: claims.tenantId,
      role: 'loan_officer',
      aud: 'whitebank-backoffice',
      iss: TOKEN_ISSUER,
      iat: start.getTime() / 1000,
      exp: start.getTime() / 1000 + 30 * 60,
    });
    expect(expiresAt.toISOString()).toBe('2026-11-27T08:30:00.000Z');
  });

  it('verifies its own token back to the same claims', () => {
    const service = serviceWith(new FakeClock(start));
    expect(service.verify(service.issue(claims).accessToken)).toEqual(claims);
  });

  it('reports an expired token as SESSION_EXPIRED', () => {
    const clock = new FakeClock(start);
    const service = serviceWith(clock);
    const { accessToken } = service.issue(claims);

    clock.advanceMinutes(31);

    expect(() => service.verify(accessToken)).toThrow(SessionExpiredError);
  });

  it('refuses a token signed with another key', () => {
    const { accessToken } = serviceWith(new FakeClock(start), 'another-secret-that-is-also-32-characters').issue(claims);
    expect(() => serviceWith(new FakeClock(start)).verify(accessToken)).toThrow(SessionInvalidError);
  });

  it('refuses a token whose payload was changed', () => {
    const service = serviceWith(new FakeClock(start));
    const [header, , signature] = service.issue(claims).accessToken.split('.');
    const forged = Buffer.from(JSON.stringify({ ...decodePayload(service.issue(claims).accessToken), role: 'approver' })).toString(
      'base64url',
    );
    expect(() => service.verify(`${header}.${forged}.${signature}`)).toThrow(SessionInvalidError);
  });

  const payload = { sub: claims.userId, tid: claims.tenantId, role: 'loan_officer' };
  const signer = new JwtService({ secret: SECRET });
  const unsigned = (): string =>
    [{ alg: 'none', typ: 'JWT' }, { ...payload, iss: TOKEN_ISSUER, aud: 'whitebank-backoffice' }]
      .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
      .join('.') + '.';

  it.each([
    ['another algorithm (HS512)', () => signer.sign(payload, { algorithm: 'HS512', issuer: TOKEN_ISSUER, audience: 'whitebank-backoffice' })],
    ['an unsigned token', unsigned],
    ['another issuer', () => signer.sign(payload, { issuer: 'someone-else', audience: 'whitebank-backoffice' })],
    ['an unknown console audience', () => signer.sign(payload, { issuer: TOKEN_ISSUER, audience: 'whitebank-superuser' })],
    ['an unknown role', () => signer.sign({ ...payload, role: 'superuser' }, { issuer: TOKEN_ISSUER, audience: 'whitebank-backoffice' })],
  ])('refuses %s', (_case, makeToken) => {
    const service = serviceWith(new SystemTimeClock());
    expect(() => service.verify(makeToken())).toThrow(SessionInvalidError);
  });

  describe('token lifetime (design D13)', () => {
    const base = { issuer: TOKEN_ISSUER, audience: 'whitebank-backoffice' };
    const verifyNow = (token: string): unknown => serviceWith(new SystemTimeClock()).verify(token);

    it.each([
      ['no exp', () => signer.sign(payload, base)],
      ['an exp 61 minutes after iat', () => signer.sign(payload, { ...base, expiresIn: 61 * 60 })],
      ['an exp a day after iat', () => signer.sign(payload, { ...base, expiresIn: 24 * 60 * 60 })],
      ['no iat', () => signer.sign(payload, { ...base, noTimestamp: true, expiresIn: 600 })],
    ])('refuses a token signed with the right key but with %s', (_case, makeToken) => {
      expect(() => verifyNow(makeToken())).toThrow(SessionInvalidError);
    });

    it('accepts an exp exactly 60 minutes after iat', () => {
      expect(verifyNow(signer.sign(payload, { ...base, expiresIn: 60 * 60 }))).toEqual(claims);
    });
  });
});

class SystemTimeClock implements Clock {
  now(): Date {
    return new Date();
  }
}
