import { loadExampleEnv } from '@whitebank-lending-mvp/base/testing';

const STOP = new Error('main-routing: stop before the app is created');

/**
 * The real main.ts, run in this process with NestFactory.create replaced by a spy
 * that records its arguments and rejects, so main stops before it opens a port or a
 * database connection. Shows main.ts hands Nest the exact-routing adapter (AIM-26, design D4).
 */
async function recordedCreateArgs(): Promise<unknown[]> {
  const saved = { ...process.env };
  loadExampleEnv();
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = '';
  process.env.DB_NAME = process.env.TEST_DB_NAME ?? 'whitebank_test';
  const exitCodes: number[] = [];
  const stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const stderr = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const exit = jest.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    exitCodes.push(code ?? 0);
    return undefined as never;
  }) as typeof process.exit);
  let recorded: unknown[] | undefined;
  try {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { NestFactory } = require('@nestjs/core') as { NestFactory: { create: (...args: unknown[]) => Promise<unknown> } };
      jest.spyOn(NestFactory, 'create').mockImplementation((...args: unknown[]) => {
        recorded = args;
        return Promise.reject(STOP);
      });
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../src/main');
    });
    const deadline = Date.now() + 15_000;
    while (exitCodes.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(exitCodes).toEqual([1]);
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
    exit.mockRestore();
    for (const key of Object.keys(process.env)) {
      if (!(key in saved)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, saved);
  }
  if (!recorded) {
    throw new Error('main.ts never called NestFactory.create');
  }
  return recorded;
}

describe('api-versioning: main.ts gives Nest the exact-routing adapter', () => {
  it('passes an Express adapter that is case-sensitive and strict as the second argument to NestFactory.create', async () => {
    const args = await recordedCreateArgs();

    // Not instanceof: main.ts runs in its own module registry, so its ExpressAdapter class is a different object.
    const adapter = args[1] as { getRouteMatchingOptions: () => unknown };
    expect(adapter.getRouteMatchingOptions()).toEqual({ caseSensitive: true, ignoreTrailingSlash: false });
  });
});
