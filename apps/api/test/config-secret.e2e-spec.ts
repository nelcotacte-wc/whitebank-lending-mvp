import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { loadExampleEnv } from '@whitebank-lending-mvp/base/testing';
import { ConfigError, loadAppConfig, RETIRED_EXAMPLE_JWT_SECRET } from '../src/config/app-config';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { AUDIENCE, bearer, forgeToken, ISSUER, paoloClaims } from './support/tokens';
import { createTestApp, resetAndSeed, signIn, STAFF } from './support/test-app';

const RETIRED = 'dev-only-placeholder-jwt-secret-change-me';
const GOOD_SECRET = 'qa-good-secret-0123456789-abcdefghijklmnop';
const PORT = '38211';

function baseEnv(): Record<string, string | undefined> {
  loadExampleEnv();
  return { ...process.env, DB_NAME: process.env.TEST_DB_NAME ?? 'whitebank_test' };
}

function configProblems(env: Record<string, string | undefined>): string[] {
  try {
    loadAppConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as ConfigError).problems as string[];
  }
  return [];
}

describe('local-stack: the retired example value is the one the task names', () => {
  it('the value the code refuses is exactly the one the repository once published', () => {
    expect(RETIRED_EXAMPLE_JWT_SECRET).toBe(RETIRED);
  });
});

describe('local-stack: No JWT secret outside production (configuration)', () => {
  it.each([
    ['development', undefined],
    ['development', ''],
    ['development', '   '],
    ['test', undefined],
    ['test', ''],
  ])('starts with a random key when NODE_ENV=%s and JWT_SECRET=%j', (nodeEnv, secret) => {
    const env: Record<string, string | undefined> = { ...baseEnv(), NODE_ENV: nodeEnv, JWT_SECRET: secret };
    if (secret === undefined) {
      delete env.JWT_SECRET;
    }

    const config = loadAppConfig(env);

    expect(config.jwtSecretGenerated).toBe(true);
    expect(config.auth.jwtSecret.length).toBeGreaterThanOrEqual(32);
    expect(config.auth.jwtSecret).not.toBe(RETIRED);
  });

  it('each process gets a different random key', () => {
    const env = { ...baseEnv(), NODE_ENV: 'development', JWT_SECRET: '' };

    const keys = new Set([1, 2, 3, 4, 5].map(() => loadAppConfig(env).auth.jwtSecret));

    expect(keys.size).toBe(5);
  });

  it('a secret that is set is used as given and is not marked generated', () => {
    const config = loadAppConfig({ ...baseEnv(), NODE_ENV: 'development', JWT_SECRET: GOOD_SECRET });

    expect(config.jwtSecretGenerated).toBe(false);
    expect(config.auth.jwtSecret).toBe(GOOD_SECRET);
  });
});

describe('local-stack: No JWT secret outside production (running app)', () => {
  it('a token signed with the retired example value is refused with 401 SESSION_INVALID while JWT_SECRET is unset', async () => {
    const testApp = await createTestApp({ env: { JWT_SECRET: '' } });
    try {
      await resetAndSeed(testApp.app);
      expect(testApp.config.jwtSecretGenerated).toBe(true);
      const forged = forgeToken(testApp, paoloClaims(testApp), { secret: RETIRED });

      const response = await testApp.http().get(v1('/backoffice/home')).set(bearer(forged));

      expectProblem(response, 401, 'SESSION_INVALID');
      expect(response.body.user).toBeUndefined();
    } finally {
      await testApp.app.close();
    }
  });

  it('a token signed with any other value published in the repository is refused too', async () => {
    const testApp = await createTestApp({ env: { JWT_SECRET: '' } });
    try {
      await resetAndSeed(testApp.app);
      const published = [
        'whitebank-dev-only',
        'whitebank-app-dev-only',
        'WhiteBank-Demo-2026',
        'WhiteBank-Demo-2026-WhiteBank-Demo-2026',
        'whitebank-dev-only-whitebank-dev-only-0123',
        'change-me',
        'secret',
      ];

      for (const secret of published) {
        const response = await testApp
          .http()
          .get(v1('/backoffice/home'))
          .set(bearer(forgeToken(testApp, paoloClaims(testApp), { secret })));
        expectProblem(response, 401, 'SESSION_INVALID');
      }
    } finally {
      await testApp.app.close();
    }
  });

  it('a real session still works with the random key', async () => {
    const testApp = await createTestApp({ env: { JWT_SECRET: '' } });
    try {
      await resetAndSeed(testApp.app);

      const session = await signIn(testApp, STAFF.paolo.email, 'backoffice');
      const response = await testApp.http().get(v1('/backoffice/home')).set(bearer(session.accessToken));

      expect(response.status).toBe(200);
    } finally {
      await testApp.app.close();
    }
  });

  it('sessions end when the API restarts: a token from one process is refused by another with no secret', async () => {
    const first = await createTestApp({ env: { JWT_SECRET: '' } });
    const second = await createTestApp({ env: { JWT_SECRET: '' } });
    try {
      await resetAndSeed(first.app);
      const session = await signIn(first, STAFF.paolo.email, 'backoffice');

      expect((await first.http().get(v1('/backoffice/home')).set(bearer(session.accessToken))).status).toBe(200);
      expectProblem(await second.http().get(v1('/backoffice/home')).set(bearer(session.accessToken)), 401, 'SESSION_INVALID');
    } finally {
      await first.app.close();
      await second.app.close();
    }
  });

  it('a signing key that is not published but is known cannot be reused: a claim set for a real user with the retired key and right audience is refused', async () => {
    const testApp = await createTestApp({ env: { JWT_SECRET: '' } });
    try {
      await resetAndSeed(testApp.app);
      const claims = {
        sub: SEED_IDS.staff.leoSantiago,
        tid: SEED_IDS.tenant,
        role: 'tenant_admin',
        aud: AUDIENCE.admin,
        iss: ISSUER,
        iat: Math.floor(testApp.clock.now().getTime() / 1000),
        exp: Math.floor(testApp.clock.now().getTime() / 1000) + 600,
      };

      const response = await testApp
        .http()
        .get(v1('/admin/home'))
        .set(bearer(forgeToken(testApp, claims, { secret: RETIRED })));

      expectProblem(response, 401, 'SESSION_INVALID');
    } finally {
      await testApp.app.close();
    }
  });
});

describe('local-stack: Missing JWT secret in production (configuration)', () => {
  it.each([undefined, '', '   '])('refuses to start with JWT_SECRET=%j, naming JWT_SECRET as missing', (secret) => {
    const env: Record<string, string | undefined> = { ...baseEnv(), NODE_ENV: 'production', JWT_SECRET: secret };
    if (secret === undefined) {
      delete env.JWT_SECRET;
    }

    const problems = configProblems(env);

    expect(problems.some((problem) => /JWT_SECRET/.test(problem) && /missing/i.test(problem))).toBe(true);
  });

  it('a production start with a proper secret is accepted and not marked generated', () => {
    const config = loadAppConfig({ ...baseEnv(), NODE_ENV: 'production', JWT_SECRET: GOOD_SECRET });

    expect(config.jwtSecretGenerated).toBe(false);
  });

  it('production never falls back to a random key', () => {
    expect(() => loadAppConfig({ ...baseEnv(), NODE_ENV: 'production', JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
  });
});

describe('local-stack: Published example secret is refused (configuration)', () => {
  it.each(['development', 'test', 'production'])('refuses the retired example value when NODE_ENV=%s', (nodeEnv) => {
    const env = { ...baseEnv(), NODE_ENV: nodeEnv, JWT_SECRET: RETIRED };

    const problems = configProblems(env);

    expect(problems.length).toBeGreaterThan(0);
    expect(problems.some((problem) => /JWT_SECRET/.test(problem) && /replace/i.test(problem))).toBe(true);
    expect(problems.join('\n')).not.toContain(RETIRED);
  });

  it('the error message names JWT_SECRET and does not print the secret', () => {
    let message = '';
    try {
      loadAppConfig({ ...baseEnv(), NODE_ENV: 'development', JWT_SECRET: RETIRED });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('JWT_SECRET');
    expect(message).not.toContain(RETIRED);
    expect(message).not.toContain('placeholder-jwt');
  });

  it('a secret shorter than 32 characters is refused without printing it', () => {
    const short = 'short-secret-value';
    let message = '';
    try {
      loadAppConfig({ ...baseEnv(), NODE_ENV: 'development', JWT_SECRET: short });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('JWT_SECRET');
    expect(message).not.toContain(short);
  });

  it('a secret that merely contains the retired value is not the retired value', () => {
    expect(() =>
      loadAppConfig({ ...baseEnv(), NODE_ENV: 'development', JWT_SECRET: `${RETIRED}-and-more-to-make-it-mine` }),
    ).not.toThrow();
  });
});

/**
 * The real main.ts, run in this process: it is the code that decides to exit and
 * that logs the random-key warning, so it is what the spec's "API starts" means.
 */
interface MainRun {
  readonly output: string;
  readonly exitCodes: number[];
  readonly close: () => Promise<void>;
}

async function runMain(overrides: Record<string, string | undefined>): Promise<MainRun> {
  const saved = { ...process.env };
  const env: Record<string, string | undefined> = { ...baseEnv(), API_PORT: PORT, ...overrides };
  for (const key of Object.keys(env)) {
    if (env[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = env[key];
    }
  }
  const chunks: string[] = [];
  const exitCodes: number[] = [];
  const stdout = jest.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  });
  const stderr = jest.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  });
  const exit = jest.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    exitCodes.push(code ?? 0);
    return undefined as never;
  }) as typeof process.exit);
  let created: { close: () => Promise<void> } | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NestFactory } = require('@nestjs/core') as { NestFactory: { create: (...args: unknown[]) => Promise<{ close: () => Promise<void> }> } };
    const original = NestFactory.create.bind(NestFactory);
    jest.spyOn(NestFactory, 'create').mockImplementation(async (...args: unknown[]) => {
      created = await original(...args);
      return created;
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../src/main');
  });
  const deadline = Date.now() + 15_000;
  while (exitCodes.length === 0 && !chunks.join('').includes('API listening') && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const restore = (): void => {
    stdout.mockRestore();
    stderr.mockRestore();
    exit.mockRestore();
    for (const key of Object.keys(process.env)) {
      if (!(key in saved)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, saved);
  };
  restore();
  return {
    output: chunks.join(''),
    exitCodes,
    close: async () => {
      await created?.close();
    },
  };
}

describe('local-stack: start-up behaviour of the real API process', () => {
  jest.setTimeout(40_000);

  it('Missing JWT secret in production: exits non-zero naming JWT_SECRET as missing', async () => {
    const run = await runMain({ NODE_ENV: 'production', JWT_SECRET: '' });

    expect(run.exitCodes).toEqual([1]);
    expect(run.output).toContain('JWT_SECRET');
    expect(run.output).toMatch(/missing/i);
  });

  it('Missing JWT secret in production: also when the variable is absent altogether', async () => {
    const run = await runMain({ NODE_ENV: 'production', JWT_SECRET: undefined });

    expect(run.exitCodes).toEqual([1]);
    expect(run.output).toMatch(/JWT_SECRET is missing/);
  });

  it.each(['development', 'test', 'production'])(
    'Published example secret is refused in %s: exits non-zero, says to replace it, and does not print it',
    async (nodeEnv) => {
      const run = await runMain({ NODE_ENV: nodeEnv, JWT_SECRET: RETIRED });

      expect(run.exitCodes).toEqual([1]);
      expect(run.output).toContain('JWT_SECRET');
      expect(run.output).toMatch(/replace/i);
      expect(run.output).not.toContain(RETIRED);
    },
  );

  it('No JWT secret outside production: starts, warns that sessions end on restart, and never prints the key', async () => {
    const run = await runMain({ NODE_ENV: 'development', JWT_SECRET: '' });
    try {
      expect(run.exitCodes).toEqual([]);
      expect(run.output).toContain('API listening');
      expect(run.output).toMatch(/sessions end when the API restarts/i);
      expect(run.output).not.toMatch(/[A-Za-z0-9_-]{43}/); // a 32-byte base64url key
      expect(run.output).not.toContain(RETIRED);
    } finally {
      await run.close();
    }
  });

  it('No JWT secret outside production: the process that started answers 401 SESSION_INVALID to a retired-secret token', async () => {
    const owner = await createTestApp();
    await resetAndSeed(owner.app);
    const run = await runMain({ NODE_ENV: 'development', JWT_SECRET: '' });
    try {
      expect(run.exitCodes).toEqual([]);
      const now = Math.floor(Date.now() / 1000);
      const token = forgeToken(
        owner,
        { ...paoloClaims(owner), iat: now, exp: now + 600 },
        { secret: RETIRED },
      );

      const response = await fetch(`http://127.0.0.1:${PORT}${v1('/backoffice/home')}`, { headers: { Authorization: `Bearer ${token}` } });

      expect(response.status).toBe(401);
      expect(((await response.json()) as { code: string }).code).toBe('SESSION_INVALID');
      expect((await fetch(`http://127.0.0.1:${PORT}/api/health`)).status).toBe(200);
    } finally {
      await run.close();
      await owner.app.close();
    }
  });
});
