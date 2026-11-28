import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import config from '../playwright.config';
import { assertLoopback, E2E_START_COMMAND, stackUrls, stackWaitMs, waitForStack, type StackUrls } from './preflight';

// These tests call the preflight functions directly. They never use `page`, `context` or
// `browser`, so no browser starts and no stack is needed (browser-journeys: "Browser
// journeys reach only a running local stack").

const REFUSAL = 'Only the local stack may be tested';
const SHORT_TIMEOUT_MS = 1500;

/**
 * A loopback port nothing listens on: a server is bound to port 0, so the system picks a free
 * port, and the server is closed again. A fixed port could be taken on another machine.
 */
async function findDeadPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

const DEAD_PORT = await findDeadPort();
const DEAD = `http://localhost:${String(DEAD_PORT)}`;

const realFetch = globalThis.fetch;

/** The address a `fetch` call was given, whatever form it came in. */
function addressOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

/** Replaces `globalThis.fetch` for one test. Every address it is asked for is recorded. */
function stubFetch(answer: (address: string) => Response | Promise<Response>): { readonly calls: string[] } {
  const calls: string[] = [];
  globalThis.fetch = (input: Parameters<typeof fetch>[0]) => {
    const address = addressOf(input);
    calls.push(address);
    return Promise.resolve(answer(address));
  };
  return { calls };
}

/** A refused connection, as undici reports it. */
function refused(): never {
  throw new TypeError('fetch failed', { cause: new Error(`connect ECONNREFUSED 127.0.0.1:${String(DEAD_PORT)}`) });
}

/**
 * Expects the failure to say, in waitForStack's wording, that `address` gave no 200 within the
 * time allowed, what it last saw, and the command that starts the e2e stack.
 */
async function expectNoAnswer(failure: Promise<void>, address: string, last: string): Promise<void> {
  await expect(failure).rejects.toThrow(
    `No 200 from ${address} within ${String(SHORT_TIMEOUT_MS)} ms allowed for the stack (last: ${last}).`,
  );
  await expect(failure).rejects.toThrow(E2E_START_COMMAND);
}

/** The `cause` of the error a failed waitForStack call rejected with. */
async function causeOf(failure: Promise<void>): Promise<unknown> {
  const error: unknown = await failure.catch((rejection: unknown) => rejection);
  expect(error).toBeInstanceOf(Error);
  return (error as Error).cause;
}

test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test.describe('Non-loopback console address refused', () => {
  const cases: readonly { readonly name: string; readonly variable: string; readonly port: number }[] = [
    { name: 'the API address', variable: 'E2E_API_URL', port: 3000 },
    { name: 'the staff console address', variable: 'E2E_BACKOFFICE_URL', port: 3001 },
    { name: 'the admin console address', variable: 'E2E_ADMIN_URL', port: 3002 },
  ];

  for (const { name, variable, port } of cases) {
    test(`${name} on a host other than loopback is refused before any request`, () => {
      const stub = stubFetch(() => new Response('ok', { status: 200 }));
      const urls = stackUrls({ [variable]: `http://example.test:${port}` });

      expect(() => assertLoopback(urls)).toThrow(REFUSAL);
      expect(() => assertLoopback(urls)).toThrow(variable);
      expect(stub.calls).toEqual([]);
    });
  }

  test('a refused address in the message names the host but never the credentials in the address', () => {
    const urls = stackUrls({ E2E_API_URL: 'http://someone:hunter2@example.test:3000' });

    let message = '';
    try {
      assertLoopback(urls);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain(REFUSAL);
    expect(message).toContain('example.test');
    expect(message).not.toContain('hunter2');
    expect(message).not.toContain('someone');
  });

  test('an address on localhost that carries credentials is refused before any request, without echoing them', () => {
    const stub = stubFetch(() => new Response('ok', { status: 200 }));
    const urls = stackUrls({ E2E_API_URL: 'http://someone:hunter2@localhost:3000' });

    let message = '';
    try {
      assertLoopback(urls);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain(REFUSAL);
    expect(message).toContain('E2E_API_URL');
    expect(message).not.toContain('someone');
    expect(message).not.toContain('hunter2');
    expect(stub.calls).toEqual([]);
  });

  for (const variable of ['E2E_API_URL', 'E2E_BACKOFFICE_URL', 'E2E_ADMIN_URL']) {
    test(`a file://localhost address in ${variable} is refused before any request`, () => {
      const stub = stubFetch(() => new Response('ok', { status: 200 }));
      const urls = stackUrls({ [variable]: 'file://localhost/x' });

      expect(() => assertLoopback(urls)).toThrow(REFUSAL);
      expect(() => assertLoopback(urls)).toThrow(variable);
      expect(stub.calls).toEqual([]);
    });
  }

  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    test(`${host} is accepted for all three addresses`, () => {
      const stub = stubFetch(() => new Response('ok', { status: 200 }));
      const urls = stackUrls({
        E2E_API_URL: `http://${host}:3000`,
        E2E_BACKOFFICE_URL: `http://${host}:3001`,
        E2E_ADMIN_URL: `http://${host}:3002`,
      });

      expect(() => {
        assertLoopback(urls);
      }).not.toThrow();
      expect(stub.calls).toEqual([]);
    });
  }

  test('with no address set, the localhost defaults are accepted', () => {
    const urls = stackUrls({});

    expect(urls).toEqual({
      api: 'http://localhost:3000',
      backoffice: 'http://localhost:3001',
      admin: 'http://localhost:3002',
    });
    expect(() => {
      assertLoopback(urls);
    }).not.toThrow();
  });
});

test.describe('Console not running', () => {
  const live: StackUrls = {
    api: 'http://localhost:3000',
    backoffice: 'http://localhost:3001',
    admin: 'http://localhost:3002',
  };

  /** Every address answers 200 except the dead one, which refuses the connection. */
  function stackWithOneDead(dead: keyof StackUrls): { readonly urls: StackUrls; readonly calls: string[] } {
    const urls: StackUrls = { ...live, [dead]: DEAD };
    const stub = stubFetch((address) => (address.startsWith(DEAD) ? refused() : new Response('ok', { status: 200 })));
    return { urls, calls: stub.calls };
  }

  test('a staff console that does not answer stops the run, naming its address and the start command', async () => {
    const { urls, calls } = stackWithOneDead('backoffice');

    const failure = waitForStack(urls, SHORT_TIMEOUT_MS);

    await expectNoAnswer(failure, `${DEAD}/sign-in`, 'connection refused');
    await expect(failure).rejects.not.toThrow('localhost:3000');
    await expect(failure).rejects.not.toThrow('localhost:3002');
    // The error that stopped the request is kept as the cause.
    const cause = await causeOf(failure);
    expect(cause).toBeInstanceOf(TypeError);
    expect((cause as TypeError).message).toBe('fetch failed');
    // The API answered first, then the dead console was tried.
    expect(calls[0]).toBe('http://localhost:3000/api/health');
    expect(calls).toContain(`${DEAD}/sign-in`);
  });

  test('an API health check that does not answer stops the run, naming its address and the start command', async () => {
    const { urls, calls } = stackWithOneDead('api');

    const failure = waitForStack(urls, SHORT_TIMEOUT_MS);

    await expectNoAnswer(failure, `${DEAD}/api/health`, 'connection refused');
    await expect(failure).rejects.not.toThrow('localhost:3001');
    expect(calls).toContain(`${DEAD}/api/health`);
    // Nothing after the failed health check was tried.
    expect(calls.some((address) => address.includes('/sign-in'))).toBe(false);
  });

  // Not in the Scenario, which names the staff console and the API. waitForStack's contract
  // is "both consoles", so the admin console is checked the same way.
  test('an admin console that does not answer stops the run, naming its address and the start command', async () => {
    const { urls } = stackWithOneDead('admin');

    const failure = waitForStack(urls, SHORT_TIMEOUT_MS);

    await expectNoAnswer(failure, `${DEAD}/sign-in`, 'connection refused');
    await expect(failure).rejects.not.toThrow('localhost:3001');
  });

  test('a console that answers with an error status counts as not running, and the status is named', async () => {
    const urls: StackUrls = { ...live, backoffice: DEAD };
    stubFetch((address) => new Response('down', { status: address.startsWith(DEAD) ? 503 : 200 }));

    const failure = waitForStack(urls, SHORT_TIMEOUT_MS);

    await expectNoAnswer(failure, `${DEAD}/sign-in`, 'HTTP 503');
  });

  test('a 503 from one address and 200 from the others stops the run at that address, naming the status', async () => {
    const stub = stubFetch((address) => new Response('down', { status: address === 'http://localhost:3002/sign-in' ? 503 : 200 }));

    const failure = waitForStack(live, SHORT_TIMEOUT_MS);

    await expectNoAnswer(failure, 'http://localhost:3002/sign-in', 'HTTP 503');
    await expect(failure).rejects.not.toThrow('localhost:3000');
    await expect(failure).rejects.not.toThrow('localhost:3001');
    // An HTTP status is not an error, so there is no cause to keep.
    expect(await causeOf(failure)).toBeUndefined();
    // The API and the staff console answered once each, and the admin console was retried.
    expect(stub.calls.slice(0, 2)).toEqual(['http://localhost:3000/api/health', 'http://localhost:3001/sign-in']);
    expect(stub.calls.filter((address) => address === 'http://localhost:3002/sign-in').length).toBeGreaterThan(1);
  });

  test('a stack that answers 200 everywhere passes', async () => {
    const stub = stubFetch(() => new Response('ok', { status: 200 }));

    await expect(waitForStack(live, SHORT_TIMEOUT_MS)).resolves.toBeUndefined();
    expect(stub.calls).toEqual([
      'http://localhost:3000/api/health',
      'http://localhost:3001/sign-in',
      'http://localhost:3002/sign-in',
    ]);
  });

  // No stub: a real connection to a port nothing listens on (found by binding port 0, see DEAD_PORT).
  test('a real refused connection on a free port stops the run, naming the first address and the start command', async () => {
    const urls = stackUrls({ E2E_API_URL: DEAD, E2E_BACKOFFICE_URL: DEAD, E2E_ADMIN_URL: DEAD });

    const failure = waitForStack(urls, SHORT_TIMEOUT_MS);

    // Observed on this machine (macOS, Node 24): undici rejects with TypeError "fetch failed",
    // whose root cause is an AggregateError with code ECONNREFUSED (one error each for ::1 and
    // 127.0.0.1). The reason is "connection refused", and the TypeError is kept as the cause.
    await expectNoAnswer(failure, `${DEAD}/api/health`, 'connection refused');
    const cause = await causeOf(failure);
    expect(cause).toBeInstanceOf(TypeError);
    expect((cause as TypeError).message).toBe('fetch failed');
    expect(((cause as TypeError).cause as NodeJS.ErrnoException).code).toBe('ECONNREFUSED');
  });

  test.describe('how long setup waits for the stack', () => {
    test('is 15 s when E2E_STACK_WAIT_MS is unset or empty', () => {
      expect(stackWaitMs({})).toBe(15_000);
      expect(stackWaitMs({ E2E_STACK_WAIT_MS: '' })).toBe(15_000);
    });

    test('is the whole number of milliseconds E2E_STACK_WAIT_MS gives', () => {
      expect(stackWaitMs({ E2E_STACK_WAIT_MS: '2000' })).toBe(2000);
    });

    for (const bad of ['0', '-5', '1.5', 'abc', '2s']) {
      test(`refuses E2E_STACK_WAIT_MS="${bad}", naming the variable`, () => {
        expect(() => stackWaitMs({ E2E_STACK_WAIT_MS: bad })).toThrow(
          'E2E_STACK_WAIT_MS must be a positive whole number of milliseconds.',
        );
      });
    }
  });

  test.describe('real refused connection, with the other two addresses answering from a local server', () => {
    let server: Server;
    let answering: string;

    test.beforeAll(async () => {
      server = createServer((_request, response) => {
        response.writeHead(200).end('ok');
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      answering = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    });

    test.afterAll(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    for (const dead of ['api', 'backoffice', 'admin'] as const) {
      test(`${dead} refusing a real connection is the address named`, async () => {
        const urls: StackUrls = { api: answering, backoffice: answering, admin: answering, [dead]: DEAD };
        const path = dead === 'api' ? '/api/health' : '/sign-in';

        const failure = waitForStack(urls, SHORT_TIMEOUT_MS);

        await expectNoAnswer(failure, `${DEAD}${path}`, 'connection refused');
        await expect(failure).rejects.not.toThrow(answering);
      });
    }
  });
});

// The suite-level clauses of the Scenarios: a run stops before any journey, and exits non-zero.
// These spawn Playwright itself, with an explicit environment, so what they prove is what
// `pnpm e2e` does. `E2E_RUN=probe` keeps a spawned run out of the `adhoc` and `e2e` folders.
// No stack and no browser are needed: the spawned runs stop before a page opens.

const E2E_ROOT = join(import.meta.dirname, '..');
const PLAYWRIGHT_BIN = join(E2E_ROOT, 'node_modules', '.bin', 'playwright');
/** One spawned run may take this long before it is killed. Generous, because a cold or busy CI runner starts Playwright slowly. */
const SPAWN_LIMIT_MS = 60_000;
/** The stack wait a spawned real run uses, so it never depends on setup's 15 s default. */
const SPAWNED_STACK_WAIT_MS = '2000';
/** Room for the server, the temp folder and the assertions around the spawns. */
const TEST_MARGIN_MS = 15_000;
const ONE_SPAWN_TEST_TIMEOUT_MS = SPAWN_LIMIT_MS + TEST_MARGIN_MS;
const TWO_SPAWNS_TEST_TIMEOUT_MS = 2 * SPAWN_LIMIT_MS + TEST_MARGIN_MS;
/** The most output of a spawned run that is kept: a JSON report of the whole suite is large. */
const SPAWN_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
/** How much of a spawned run's stderr goes into a failure message. */
const STDERR_SHOWN_CHARS = 1000;
const execFileAsync = promisify(execFile);

interface Spawned {
  readonly code: number;
  /** True when the run was killed for going past SPAWN_LIMIT_MS. */
  readonly killed: boolean;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs the package's own Playwright in apps/e2e. Only PATH, HOME and what the test passes are set. */
async function runPlaywright(args: readonly string[], env: Readonly<Record<string, string>>): Promise<Spawned> {
  const base: Record<string, string> = {};
  for (const name of ['PATH', 'HOME']) {
    const value = process.env[name];
    if (value !== undefined) {
      base[name] = value;
    }
  }
  try {
    const { stdout, stderr } = await execFileAsync(PLAYWRIGHT_BIN, [...args], {
      cwd: E2E_ROOT,
      env: { ...base, E2E_RUN: 'probe', ...env },
      timeout: SPAWN_LIMIT_MS,
      maxBuffer: SPAWN_MAX_OUTPUT_BYTES,
    });
    return { code: 0, killed: false, stdout, stderr };
  } catch (error) {
    const failure = error as { code?: unknown; killed?: unknown; stdout?: unknown; stderr?: unknown };
    return {
      code: typeof failure.code === 'number' ? failure.code : -1,
      killed: failure.killed === true,
      stdout: typeof failure.stdout === 'string' ? failure.stdout : '',
      stderr: typeof failure.stderr === 'string' ? failure.stderr : '',
    };
  }
}

interface JsonTest {
  readonly projectName: string;
  readonly status: string;
  readonly results: readonly { readonly status: string; readonly error?: { readonly message?: string } }[];
}
interface JsonSuite {
  readonly specs?: readonly { readonly file: string; readonly tests: readonly JsonTest[] }[];
  readonly suites?: readonly JsonSuite[];
}
interface ReportedTest extends JsonTest {
  /** The spec file the test is in, as the report names it. */
  readonly file: string;
}

function jsonTests(suite: JsonSuite): ReportedTest[] {
  const own = (suite.specs ?? []).flatMap((spec) => spec.tests.map((test) => ({ ...test, file: spec.file })));
  return [...own, ...(suite.suites ?? []).flatMap(jsonTests)];
}

/** What a failed expectation about a spawned run should say: its exit code and the start of its stderr. */
function describeRun(run: Spawned): string {
  const stderr = run.stderr.trim().slice(0, STDERR_SHOWN_CHARS);
  const ending = run.killed ? `killed after ${String(SPAWN_LIMIT_MS)} ms (spawn limit)` : `exit code ${String(run.code)}`;
  return `${ending}, stderr: ${stderr === '' ? '(empty)' : stderr}`;
}

/** The suite of a `--reporter=json` run. Throws, with the exit code and stderr, when stdout is not a report. */
function parseJsonReport(run: Spawned): JsonSuite {
  if (run.stdout.trim() === '') {
    throw new Error(`The run printed no JSON report (${describeRun(run)}).`);
  }
  try {
    return JSON.parse(run.stdout) as JsonSuite;
  } catch {
    throw new Error(`The run's output is not a JSON report (${describeRun(run)}).`);
  }
}

test.describe('Non-loopback console address refused, through the real config', () => {
  test('a run with a non-loopback address stops at loading the config, before any test', async () => {
    test.setTimeout(ONE_SPAWN_TEST_TIMEOUT_MS);

    const run = await runPlaywright(['test', '--list', '--reporter=list'], { E2E_API_URL: 'http://example.test:3000' });

    expect(run.code, describeRun(run)).not.toBe(0);
    const output = `${run.stdout}\n${run.stderr}`;
    expect(output).toContain(REFUSAL);
    expect(output).toContain('E2E_API_URL');
    expect(output).not.toContain('Total:');
  });
});

test.describe('Setup runs first and stops the run', () => {
  const projects = config.projects ?? [];
  const dependenciesOf = (name: string): readonly string[] | undefined => projects.find((project) => project.name === name)?.dependencies;
  const testMatchOf = (name: string): unknown => projects.find((project) => project.name === name)?.testMatch;

  test('desktop and phone depend on setup, setup on setup-auth, setup-auth on setup-preflight', () => {
    expect(dependenciesOf('desktop')).toEqual(['setup']);
    expect(dependenciesOf('phone')).toEqual(['setup']);
    expect(dependenciesOf('setup')).toEqual(['setup-auth']);
    expect(dependenciesOf('setup-auth')).toEqual(['setup-preflight']);
    expect(dependenciesOf('setup-preflight') ?? []).toEqual([]);
  });

  test('each setup project runs its own file: preflight, then auth, then the fresh-stack check', () => {
    expect(testMatchOf('setup-preflight')).toBe('setup/preflight.setup.ts');
    expect(testMatchOf('setup-auth')).toBe('setup/auth.setup.ts');
    expect(testMatchOf('setup')).toBe('setup/fresh-stack.setup.ts');
  });

  test('the harness project has no dependencies', () => {
    expect(projects.some((project) => project.name === 'harness')).toBe(true);
    expect(dependenciesOf('harness') ?? []).toEqual([]);
  });

  // The config reads E2E_SELFCHECK when it loads, so the two cases are two spawned runs.
  // `--list` runs nothing and starts no browser.
  test('the selfcheck project exists only with E2E_SELFCHECK=1', async () => {
    test.setTimeout(TWO_SPAWNS_TEST_TIMEOUT_MS);
    const args = ['test', '--list', '--reporter=list', '--project', 'selfcheck'];

    const without = await runPlaywright(args, {});
    const withFlag = await runPlaywright(args, { E2E_SELFCHECK: '1' });

    expect(without.code, describeRun(without)).not.toBe(0);
    expect(`${without.stdout}\n${without.stderr}`).toContain('selfcheck');
    expect(`${without.stdout}\n${without.stderr}`).not.toContain('Total:');
    expect(withFlag.code).toBe(0);
    expect(withFlag.stdout).toContain('[selfcheck]');
  });

  test.describe('a console that is not running, through a real run', () => {
    let answering: Server;
    let answeringAddress: string;
    let emptyBrowsers: string;

    test.beforeAll(async () => {
      // The API and the admin console answer from a local server, so the staff console is the
      // first dead address whether or not the real stack is up.
      answering = createServer((_request, response) => {
        response.writeHead(200).end('ok');
      });
      await new Promise<void>((resolve) => answering.listen(0, '127.0.0.1', resolve));
      answeringAddress = `http://127.0.0.1:${String((answering.address() as AddressInfo).port)}`;
      emptyBrowsers = mkdtempSync(join(tmpdir(), 'e2e-no-browsers-'));
    });

    test.afterAll(async () => {
      // The folder goes even when closing the server throws.
      try {
        answering.closeAllConnections();
        await new Promise<void>((resolve) => answering.close(() => resolve()));
      } finally {
        rmSync(emptyBrowsers, { recursive: true, force: true });
      }
    });

    test('setup-preflight fails naming the address and the start command, and no journey runs', async () => {
      test.setTimeout(ONE_SPAWN_TEST_TIMEOUT_MS);

      const run = await runPlaywright(['test', '--project', 'desktop', '--project', 'phone', '--reporter=json'], {
        E2E_API_URL: answeringAddress,
        E2E_ADMIN_URL: answeringAddress,
        E2E_BACKOFFICE_URL: DEAD,
        E2E_STACK_WAIT_MS: SPAWNED_STACK_WAIT_MS,
        // Empty: a run that tried to launch Chromium would fail on the missing executable instead.
        PLAYWRIGHT_BROWSERS_PATH: emptyBrowsers,
      });

      expect(run.code, describeRun(run)).not.toBe(0);
      const tests = jsonTests(parseJsonReport(run));
      const ran = (name: string): ReportedTest[] => tests.filter((one) => one.projectName === name && one.results.length > 0);

      const preflight = ran('setup-preflight');
      expect(preflight).toHaveLength(1);
      expect(preflight[0]?.file).toBe('setup/preflight.setup.ts');
      expect(preflight[0]?.results.at(-1)?.status).toBe('failed');
      const message = preflight[0]?.results.at(-1)?.error?.message ?? '';
      expect(message).toContain(`${DEAD}/sign-in`);
      expect(message).toContain(E2E_START_COMMAND);
      expect(message).not.toContain('Executable doesn');

      // The later steps and every journey are in the report, and every one of them was skipped.
      for (const name of ['setup-auth', 'setup', 'desktop', 'phone']) {
        const listed = tests.filter((one) => one.projectName === name);
        expect(listed.length, `${name} must be listed`).toBeGreaterThan(0);
        expect(ran(name), `${name} must not have run`).toEqual([]);
        expect(listed.every((one) => one.status === 'skipped'), `${name} must be all skipped`).toBe(true);
      }
    });
  });
});
