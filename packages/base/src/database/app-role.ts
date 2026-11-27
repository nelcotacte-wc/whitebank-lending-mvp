import type { DataSource } from 'typeorm';

/** The database login the API connects with. Migrations grant it what each feature reads. */
export const APP_ROLE_NAME = 'whitebank_app';

export interface AppRoleCredentials {
  readonly username: string;
  readonly password: string;
}

const ROLE_NAME = /^[a-z_][a-z0-9_]*$/;
const MAX_ROLE_NAME_LENGTH = 63;
/** Arbitrary constant naming the advisory lock that serialises role changes. */
const APP_ROLE_LOCK_KEY = 7_283_001;

export class InvalidAppRoleError extends Error {
  constructor(reason: string) {
    super(`Invalid database app login: ${reason}`);
    this.name = 'InvalidAppRoleError';
  }
}

/**
 * Creates the API's database login, or updates it to match: LOGIN, but not a
 * superuser, no database or role creation, and no inherited privileges. It
 * owns nothing; each migration grants it the table privileges its feature
 * needs. Run by the owner before migrating, and idempotent, so every start is
 * safe. The name comes from configuration, not from a user, but is still
 * checked and quoted. The password never appears in an error.
 */
export async function ensureAppRole(owner: DataSource, credentials: AppRoleCredentials): Promise<void> {
  const name = quoteIdentifier(credentials.username);
  const password = quoteLiteral(credentials.password);
  const attributes = `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION PASSWORD ${password}`;
  // Roles are shared by the whole cluster, so two runs at once (for example two
  // test suites) must not both try to create it. One connection holds the lock.
  const runner = owner.createQueryRunner();
  try {
    await runner.query('SELECT pg_advisory_lock($1)', [APP_ROLE_LOCK_KEY]);
    const existing = (await runner.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [credentials.username])) as unknown[];
    await runner.query(`${existing.length === 0 ? 'CREATE' : 'ALTER'} ROLE ${name} ${attributes}`);
  } finally {
    await runner.query('SELECT pg_advisory_unlock($1)', [APP_ROLE_LOCK_KEY]).catch(() => undefined);
    await runner.release();
  }
}

/** True when the name is safe to use as the login name (lower-case, digits, underscores). */
export function isValidAppRoleName(name: string): boolean {
  return name.length <= MAX_ROLE_NAME_LENGTH && ROLE_NAME.test(name);
}

export function quoteIdentifier(name: string): string {
  if (!isValidAppRoleName(name)) {
    throw new InvalidAppRoleError('the name must be lower-case letters, digits and underscores, starting with a letter or underscore');
  }
  return `"${name}"`;
}

function quoteLiteral(value: string): string {
  if (value === '' || value.includes('\0')) {
    throw new InvalidAppRoleError('the password must be set');
  }
  return `'${value.replaceAll("'", "''")}'`;
}
