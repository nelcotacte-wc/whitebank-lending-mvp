import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ROLE_NAME } from '@whitebank-lending-mvp/base';
import { ConfigError, loadAppConfig, loadDatabaseCommandConfig, RETIRED_EXAMPLE_JWT_SECRET, SIGN_IN_THROTTLE } from './app-config';

const valid = {
  NODE_ENV: 'development',
  DB_HOST: 'localhost',
  DB_PORT: '5433',
  DB_USER: 'whitebank',
  DB_PASSWORD: 'db-password-value',
  DB_APP_USER: 'whitebank_app',
  DB_APP_PASSWORD: 'app-password-value',
  DB_NAME: 'whitebank',
  JWT_SECRET: 'a-real-looking-secret-of-at-least-32-chars',
  SESSION_TTL_MINUTES: '30',
  BACKOFFICE_PUBLIC_URL: 'http://localhost:3001',
  ADMIN_PUBLIC_URL: 'http://localhost:3002',
};

function problemsFor(env: Record<string, string | undefined>): readonly string[] {
  try {
    loadAppConfig(env);
    return [];
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.problems;
    }
    throw error;
  }
}

describe('loadAppConfig (local-stack spec)', () => {
  it('reads a valid configuration', () => {
    const config = loadAppConfig(valid);

    expect(config.environment).toBe('development');
    expect(config.auth.sessionTtlMinutes).toBe(30);
    expect(config.database.port).toBe(5433);
    expect(config.port).toBe(3000);
  });

  it('connects the API as the limited login, never the owner', () => {
    const { database } = loadAppConfig(valid);

    expect(database).toMatchObject({ username: 'whitebank_app', password: 'app-password-value', database: 'whitebank' });
    expect(loadAppConfig({ ...valid, DB_USER: undefined, DB_PASSWORD: undefined }).database.username).toBe('whitebank_app');
  });

  it.each(['DB_APP_USER', 'DB_APP_PASSWORD'])('refuses a missing %s, naming it', (name) => {
    expect(problemsFor({ ...valid, [name]: undefined })).toEqual([`${name} is missing`]);
  });

  it.each(['wb_owner', 'Whitebank_App', 'other_app', 'app"; DROP ROLE x; --'])(
    'refuses the login name %p, naming the variable and the required login, never the password',
    (name) => {
      const problems = problemsFor({ ...valid, DB_APP_USER: name });

      expect(problems).toEqual(['DB_APP_USER must be whitebank_app, the login the migrations grant to']);
      expect(problems.join()).not.toContain('app-password-value');
      expect(problems.join()).not.toContain(name);
    },
  );

  it('refuses a different login for the database commands too', () => {
    expect(() => loadDatabaseCommandConfig({ ...valid, DB_APP_USER: 'other_app', SEED_DEMO_PASSWORD: 'demo' })).toThrow(
      'DB_APP_USER must be whitebank_app',
    );
  });

  it('uses the one role name the grant migration uses', () => {
    expect(APP_ROLE_NAME).toBe('whitebank_app');
    expect(loadAppConfig(valid).database.username).toBe(APP_ROLE_NAME);
  });

  describe('JWT secret (design D13)', () => {
    it.each(['development', 'test'])('No JWT secret outside production: %s gets a random key for this process', (environment) => {
      const first = loadAppConfig({ ...valid, NODE_ENV: environment, JWT_SECRET: undefined });
      const second = loadAppConfig({ ...valid, NODE_ENV: environment, JWT_SECRET: '' });

      expect(first.jwtSecretGenerated).toBe(true);
      expect(first.auth.jwtSecret.length).toBeGreaterThanOrEqual(32);
      expect(second.auth.jwtSecret).not.toBe(first.auth.jwtSecret);
      expect(second.auth.jwtSecret).not.toBe(RETIRED_EXAMPLE_JWT_SECRET);
    });

    it('treats a blank secret as unset', () => {
      expect(loadAppConfig({ ...valid, JWT_SECRET: '   ' }).jwtSecretGenerated).toBe(true);
    });

    it('uses a secret that is set, and says it was not generated', () => {
      const config = loadAppConfig(valid);

      expect(config.auth.jwtSecret).toBe(valid.JWT_SECRET);
      expect(config.jwtSecretGenerated).toBe(false);
    });

    it.each([undefined, ''])('Missing JWT secret in production: %p', (value) => {
      expect(problemsFor({ ...valid, NODE_ENV: 'production', JWT_SECRET: value })).toEqual(['JWT_SECRET is missing']);
    });

    it('refuses a secret shorter than 32 characters without printing it', () => {
      const problems = problemsFor({ ...valid, JWT_SECRET: 'short-secret' });

      expect(problems).toEqual(['JWT_SECRET must be at least 32 characters']);
      expect(problems.join()).not.toContain('short-secret');
    });

    it.each(['development', 'test', 'production'])('Published example secret is refused in %s without printing it', (environment) => {
      const problems = problemsFor({ ...valid, NODE_ENV: environment, JWT_SECRET: RETIRED_EXAMPLE_JWT_SECRET });

      expect(problems).toEqual([expect.stringMatching(/^JWT_SECRET is a published example value; replace it/)]);
      expect(problems.join()).not.toContain(RETIRED_EXAMPLE_JWT_SECRET);
    });
  });

  it.each(['0', '61', 'thirty', '1.5'])('refuses a session lifetime of %p', (ttl) => {
    expect(problemsFor({ ...valid, SESSION_TTL_MINUTES: ttl })).toEqual([
      'SESSION_TTL_MINUTES must be a whole number from 1 to 60',
    ]);
  });

  it('defaults the session lifetime to 30 minutes', () => {
    expect(loadAppConfig({ ...valid, SESSION_TTL_MINUTES: undefined }).auth.sessionTtlMinutes).toBe(30);
  });

  describe('Simulated services (simulated-services spec)', () => {
    it('Default mode: nothing set gives normal, normal and 3000', () => {
      expect(loadAppConfig(valid).simulatedServices).toEqual({
        creditBureauMode: 'normal',
        kycAmlMode: 'normal',
        eSignatureMode: 'normal',
        timeoutMs: 3000,
      });
      expect(
        loadAppConfig({ ...valid, SIM_CREDIT_BUREAU_MODE: '', SIM_KYC_AML_MODE: ' ', SIM_E_SIGNATURE_MODE: '', SIM_SERVICE_TIMEOUT_MS: '' })
          .simulatedServices,
      ).toEqual({ creditBureauMode: 'normal', kycAmlMode: 'normal', eSignatureMode: 'normal', timeoutMs: 3000 });
    });

    it('reads each service mode and the timeout', () => {
      const config = loadAppConfig({
        ...valid,
        SIM_CREDIT_BUREAU_MODE: 'outage',
        SIM_KYC_AML_MODE: 'timeout',
        SIM_E_SIGNATURE_MODE: 'outage',
        SIM_SERVICE_TIMEOUT_MS: '2000',
      });

      expect(config.simulatedServices).toEqual({
        creditBureauMode: 'outage',
        kycAmlMode: 'timeout',
        eSignatureMode: 'outage',
        timeoutMs: 2000,
      });
    });

    it.each([
      ['SIM_CREDIT_BUREAU_MODE', 'broken'],
      ['SIM_KYC_AML_MODE', 'Outage'],
      ['SIM_E_SIGNATURE_MODE', 'slow'],
    ])('Unknown fault mode: %s=%p is refused, naming the variable and not the value', (name, value) => {
      const problems = problemsFor({ ...valid, [name]: value });

      expect(problems).toEqual([`${name} must be one of normal, outage, timeout`]);
      expect(problems.join()).not.toContain(value);
    });

    it.each(['50', '99', '10001', '3000.5', 'slow'])(
      'Timeout out of range: SIM_SERVICE_TIMEOUT_MS=%p is refused, naming the variable and not the value',
      (value) => {
        const problems = problemsFor({ ...valid, SIM_SERVICE_TIMEOUT_MS: value });

        expect(problems).toEqual(['SIM_SERVICE_TIMEOUT_MS must be a whole number from 100 to 10000']);
        expect(problems.join()).not.toContain(value);
      },
    );

    it.each(['100', '10000'])('accepts the timeout boundary %p', (value) => {
      expect(loadAppConfig({ ...valid, SIM_SERVICE_TIMEOUT_MS: value }).simulatedServices.timeoutMs).toBe(Number(value));
    });
  });

  it('lists every problem at once, by name only', () => {
    const problems = problemsFor({ ...valid, DB_HOST: undefined, DB_APP_PASSWORD: '', NODE_ENV: 'staging' });

    expect(problems).toEqual(['NODE_ENV must be one of development, test, production', 'DB_APP_PASSWORD is missing', 'DB_HOST is missing']);
  });

  it('keeps the retired example secret out of .env.example', () => {
    const example = readFileSync(join(__dirname, '../../../../.env.example'), 'utf8');
    expect(example).not.toContain(RETIRED_EXAMPLE_JWT_SECRET);
  });

  it('limits sign-in to 5 attempts per account and 60 per address, each per 60 seconds', () => {
    expect(SIGN_IN_THROTTLE.email).toEqual({ name: 'email', limit: 5, ttlMs: 60_000 });
    expect(SIGN_IN_THROTTLE.address).toEqual({ name: 'address', limit: 60, ttlMs: 60_000 });
  });
});

describe('loadDatabaseCommandConfig', () => {
  it('needs the owner login, the app login and the seed password, not the JWT secret', () => {
    const config = loadDatabaseCommandConfig({ ...valid, JWT_SECRET: undefined, SEED_DEMO_PASSWORD: 'demo' });

    expect(config.seedDemoPassword).toBe('demo');
    expect(config.database).toMatchObject({ username: 'whitebank', password: 'db-password-value' });
    expect(config.appRole).toEqual({ username: 'whitebank_app', password: 'app-password-value' });
  });

  it('refuses a missing app login, naming the variable', () => {
    expect(() => loadDatabaseCommandConfig({ ...valid, DB_APP_PASSWORD: undefined, SEED_DEMO_PASSWORD: 'demo' })).toThrow(
      'DB_APP_PASSWORD is missing',
    );
  });

  it('refuses a missing seed password', () => {
    expect(() => loadDatabaseCommandConfig(valid)).toThrow('SEED_DEMO_PASSWORD is missing');
  });
});
