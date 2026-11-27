import { createHmac } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import type { Role } from '@whitebank-lending-mvp/core';
import { ownerConnection, type TestApp } from './test-app';

export const ISSUER = 'whitebank-lending-api';
export const AUDIENCE = { backoffice: 'whitebank-backoffice', admin: 'whitebank-admin' } as const;
export const OTHER_KEY = 'a-different-signing-key-that-is-long-enough-1234567890';

export interface ForgedClaims {
  sub: string;
  tid: string;
  role: string;
  aud: string | undefined;
  iss: string | undefined;
  iat: number;
  exp: number;
}

/** Claims for a valid session of Paolo Tan on the staff console, timed by the test app's fake clock. */
export function paoloClaims(testApp: TestApp, ttlSeconds = 600): ForgedClaims {
  const iat = Math.floor(testApp.clock.now().getTime() / 1000);
  return {
    sub: SEED_IDS.staff.paoloTan,
    tid: SEED_IDS.tenant,
    role: 'loan_officer',
    aud: AUDIENCE.backoffice,
    iss: ISSUER,
    iat,
    exp: iat + ttlSeconds,
  };
}

export interface ForgeOptions {
  readonly secret?: string;
  readonly algorithm?: 'HS256' | 'HS384' | 'HS512';
}

/** Signs arbitrary claims. Defaults to the API's own key, so only the claims are wrong. */
export function forgeToken(testApp: TestApp, claims: Partial<ForgedClaims> & ForgedClaims, options: ForgeOptions = {}): string {
  const jwt = new JwtService();
  const payload: Record<string, unknown> = { ...claims };
  for (const key of Object.keys(payload)) {
    if (payload[key] === undefined) {
      delete payload[key];
    }
  }
  return jwt.sign(payload, {
    secret: options.secret ?? testApp.config.auth.jwtSecret,
    algorithm: options.algorithm ?? 'HS256',
  });
}

export function decodePayload(token: string): Record<string, unknown> {
  const part = token.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
}

/** Same header and signature, different payload: a tampered session. */
export function tamperPayload(token: string, changes: Record<string, unknown>): string {
  const [header, , signature] = token.split('.');
  const payload = { ...decodePayload(token), ...changes };
  return `${header}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
}

export function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

export async function setUserActive(testApp: TestApp, userId: string, isActive: boolean): Promise<void> {
  await (await ownerConnection(testApp.app)).query('UPDATE staff_users SET is_active = $1 WHERE id = $2', [isActive, userId]);
}

export async function setUserRole(testApp: TestApp, userId: string, role: Role): Promise<void> {
  await (await ownerConnection(testApp.app)).query('UPDATE staff_users SET role = $1 WHERE id = $2', [role, userId]);
}

/** Signs any payload with HS256 by hand, so claims a JWT library would refuse (a string `exp`) can be sent. */
export function signRaw(payload: Record<string, unknown>, secret: string): string {
  const encode = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}
