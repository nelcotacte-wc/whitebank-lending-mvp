import type { Console } from '@whitebank-lending-mvp/core';

export interface StaffAuthConfig {
  /** HS256 signing key, at least 32 characters (checked at start-up). */
  readonly jwtSecret: string;
  /** Session lifetime, 1–60 minutes. */
  readonly sessionTtlMinutes: number;
  /** Public address of each console, used to point users to the right one. */
  readonly consoleUrls: Readonly<Record<Console, string>>;
}

export const STAFF_AUTH_CONFIG = Symbol('STAFF_AUTH_CONFIG');
