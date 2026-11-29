import { randomBytes } from 'node:crypto';
import {
  APP_ROLE_NAME,
  type AppRoleCredentials,
  type DatabaseConfig,
  type StaffAuthConfig,
} from '@whitebank-lending-mvp/base';
import { ENVIRONMENTS, Environment, isEnvironment, MAX_SESSION_MINUTES } from '@whitebank-lending-mvp/core';
import {
  CORE_BANKING_FAULT_MODES,
  FAULT_MODES,
  type FaultMode,
  isCoreBankingFaultMode,
  isFaultMode,
} from '../adapters/simulated-service-faults';

/**
 * The JWT secret this repository once published in .env.example. Anyone could
 * read it, so it is refused in every mode (design D13). It is not the default.
 */
export const RETIRED_EXAMPLE_JWT_SECRET = 'dev-only-placeholder-jwt-secret-change-me';

const MIN_JWT_SECRET_LENGTH = 32;
const GENERATED_KEY_BYTES = 32;

/**
 * Sign-in rate limits (design D5, D13), as two named throttlers: 5 attempts per
 * account per 60 seconds, and 60 attempts per network address per 60 seconds.
 */
export const SIGN_IN_THROTTLE = {
  email: { name: 'email', limit: 5, ttlMs: 60_000 },
  address: { name: 'address', limit: 60, ttlMs: 60_000 },
} as const;

/**
 * Mode-change rate limit (simulated-service-modes spec, design D10): 10 changes per administrator per 60 seconds,
 * counted in the same fixed windows as the sign-in throttle.
 */
export const MODE_CHANGE_THROTTLE = { name: 'mode_change', limit: 10, ttlMs: 60_000 } as const;

/** Fault modes and the call deadline for the simulated services (simulated-services spec, design D6). */
export interface SimulatedServicesConfig {
  readonly creditBureauMode: FaultMode;
  readonly kycAmlMode: FaultMode;
  readonly eSignatureMode: FaultMode;
  /** Deadline for each service call, in milliseconds. */
  readonly timeoutMs: number;
}

export const DEFAULT_SERVICE_TIMEOUT_MS = 3000;

/** Fault modes for the simulated core banking and disbursement services (simulated-core-banking and simulated-disbursement specs, design D7). */
export interface SimulatedCoreConfig {
  readonly coreBankingMode: FaultMode;
  readonly disbursementMode: FaultMode;
}

/** Whether the admin console's simulated-service mode controls are served (simulated-service-modes spec, design D1). */
export interface SimulationControlsConfig {
  readonly enabled: boolean;
}

export interface AppConfig {
  readonly environment: Environment;
  readonly port: number;
  /** The API's limited login (DB_APP_USER), never the owner. */
  readonly database: DatabaseConfig;
  readonly auth: StaffAuthConfig;
  readonly simulatedServices: SimulatedServicesConfig;
  readonly simulatedCore: SimulatedCoreConfig;
  readonly simulationControls: SimulationControlsConfig;
  /** True when JWT_SECRET was unset and `auth.jwtSecret` is a random key for this process. */
  readonly jwtSecretGenerated: boolean;
}

export interface DatabaseCommandConfig {
  readonly environment: Environment;
  /** The owner login: runs migrations and the seed. */
  readonly database: DatabaseConfig;
  /** The API's limited login, created or updated before migrating. */
  readonly appRole: AppRoleCredentials;
  readonly seedDemoPassword: string;
}

type Env = Readonly<Record<string, string | undefined>>;

/** Lists every invalid variable by name. Never includes a value. */
export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid configuration:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/** Reads and checks the API's configuration at start-up (local-stack spec). */
export function loadAppConfig(env: Env): AppConfig {
  const reader = new EnvReader(env);
  const environment = reader.environment();
  const { secret, generated } = jwtSecret(reader, environment);
  const appRole = appRoleCredentials(reader);
  const config: AppConfig = {
    environment,
    port: reader.integer('API_PORT', { min: 1, max: 65535, fallback: 3000 }),
    database: { ...databaseLocation(reader), username: appRole.username, password: appRole.password },
    jwtSecretGenerated: generated,
    auth: {
      jwtSecret: secret,
      sessionTtlMinutes: reader.integer('SESSION_TTL_MINUTES', { min: 1, max: MAX_SESSION_MINUTES, fallback: 30 }),
      consoleUrls: { backoffice: reader.url('BACKOFFICE_PUBLIC_URL'), admin: reader.url('ADMIN_PUBLIC_URL') },
    },
    simulatedServices: {
      creditBureauMode: reader.enumeration('SIM_CREDIT_BUREAU_MODE', FAULT_MODES, isFaultMode, 'normal'),
      kycAmlMode: reader.enumeration('SIM_KYC_AML_MODE', FAULT_MODES, isFaultMode, 'normal'),
      eSignatureMode: reader.enumeration('SIM_E_SIGNATURE_MODE', FAULT_MODES, isFaultMode, 'normal'),
      timeoutMs: reader.integer('SIM_SERVICE_TIMEOUT_MS', { min: 100, max: 10_000, fallback: DEFAULT_SERVICE_TIMEOUT_MS }),
    },
    simulatedCore: {
      coreBankingMode: reader.enumeration('SIM_CORE_BANKING_MODE', CORE_BANKING_FAULT_MODES, isCoreBankingFaultMode, 'normal'),
      disbursementMode: reader.enumeration('SIM_DISBURSEMENT_MODE', FAULT_MODES, isFaultMode, 'normal'),
    },
    simulationControls: { enabled: simulationControlsEnabled(reader, environment) },
  };
  reader.throwIfInvalid();
  return config;
}

/** Configuration for the migrate, seed and prepare-database commands. */
export function loadDatabaseCommandConfig(env: Env): DatabaseCommandConfig {
  const reader = new EnvReader(env);
  const config: DatabaseCommandConfig = {
    environment: reader.environment(),
    database: {
      ...databaseLocation(reader),
      username: reader.string('DB_USER') ?? '',
      password: reader.string('DB_PASSWORD') ?? '',
    },
    appRole: appRoleCredentials(reader),
    seedDemoPassword: reader.string('SEED_DEMO_PASSWORD') ?? '',
  };
  reader.throwIfInvalid();
  return config;
}

/**
 * An unset or empty secret outside production means a random key for this
 * process, so no published value can ever sign a session (design D13).
 */
function jwtSecret(reader: EnvReader, environment: Environment): { secret: string; generated: boolean } {
  const value = reader.optionalString('JWT_SECRET');
  if (value === undefined) {
    if (environment === Environment.Production) {
      reader.problem('JWT_SECRET is missing');
      return { secret: '', generated: false };
    }
    return { secret: randomBytes(GENERATED_KEY_BYTES).toString('base64url'), generated: true };
  }
  if (value === RETIRED_EXAMPLE_JWT_SECRET) {
    reader.problem('JWT_SECRET is a published example value; replace it with a secret of your own, or leave it unset outside production');
  } else if (value.length < MIN_JWT_SECRET_LENGTH) {
    reader.problem(`JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters`);
  }
  return { secret: value, generated: false };
}

/**
 * SIM_CONTROLS_ENABLED is `true` or `false`. Unset or blank means on outside production and off in production,
 * and production refuses `true`, so the controls cannot run there (design D1). Never prints the value.
 */
function simulationControlsEnabled(reader: EnvReader, environment: Environment): boolean {
  const name = 'SIM_CONTROLS_ENABLED';
  const isProduction = environment === Environment.Production;
  const value = reader.optionalString(name)?.trim();
  if (value === undefined) {
    return !isProduction;
  }
  if (value !== 'true' && value !== 'false') {
    reader.problem(`${name} must be true or false`);
    return false;
  }
  if (value === 'true' && isProduction) {
    reader.problem(`${name} cannot be true in production`);
    return false;
  }
  return value === 'true';
}

function appRoleCredentials(reader: EnvReader): AppRoleCredentials {
  const username = reader.string('DB_APP_USER') ?? '';
  // The grant migration names this login, so any other name would connect with no privileges.
  if (username !== '' && username !== APP_ROLE_NAME) {
    reader.problem(`DB_APP_USER must be ${APP_ROLE_NAME}, the login the migrations grant to`);
  }
  return { username, password: reader.string('DB_APP_PASSWORD') ?? '' };
}

function databaseLocation(reader: EnvReader): Omit<DatabaseConfig, 'username' | 'password'> {
  return {
    host: reader.string('DB_HOST') ?? '',
    port: reader.integer('DB_PORT', { min: 1, max: 65535 }),
    database: reader.string('DB_NAME') ?? '',
  };
}

class EnvReader {
  private readonly problems: string[] = [];

  constructor(private readonly env: Env) {}

  problem(message: string): void {
    this.problems.push(message);
  }

  environment(): Environment {
    const value = this.env.NODE_ENV ?? Environment.Development;
    if (!isEnvironment(value)) {
      this.problem(`NODE_ENV must be one of ${ENVIRONMENTS.join(', ')}`);
      return Environment.Development;
    }
    return value;
  }

  /** The value when set and not blank; undefined otherwise. Not a problem by itself. */
  optionalString(name: string): string | undefined {
    const value = this.env[name];
    return value === undefined || value.trim() === '' ? undefined : value;
  }

  string(name: string): string | undefined {
    const value = this.env[name];
    if (value === undefined || value.trim() === '') {
      this.problem(`${name} is missing`);
      return undefined;
    }
    return value;
  }

  integer(name: string, rule: { min: number; max: number; fallback?: number }): number {
    const raw = this.env[name];
    if ((raw === undefined || raw === '') && rule.fallback !== undefined) {
      return rule.fallback;
    }
    const value = Number(raw);
    if (raw === undefined || raw === '' || !Number.isInteger(value) || value < rule.min || value > rule.max) {
      this.problem(`${name} must be a whole number from ${rule.min} to ${rule.max}`);
      return rule.fallback ?? rule.min;
    }
    return value;
  }

  /** One of a fixed set of words; the fallback when unset or blank. Never prints the value. */
  enumeration<T extends string>(
    name: string,
    allowed: readonly T[],
    isAllowed: (value: string) => value is T,
    fallback: T,
  ): T {
    const value = this.optionalString(name);
    if (value === undefined) {
      return fallback;
    }
    if (!isAllowed(value)) {
      this.problem(`${name} must be one of ${allowed.join(', ')}`);
      return fallback;
    }
    return value;
  }

  url(name: string): string {
    const value = this.string(name);
    if (value !== undefined && !/^https?:\/\/[^\s]+$/.test(value)) {
      this.problem(`${name} must be an http or https URL`);
    }
    return value ?? '';
  }

  throwIfInvalid(): void {
    if (this.problems.length > 0) {
      throw new ConfigError(this.problems);
    }
  }
}
