// Safety checks run before any browser journey (AIM-10 design D2). Plain functions,
// so the `harness` project can test them with no stack and no browser.

/** The three addresses the suite may reach. The API is used only for its health check. */
export interface StackUrls {
  readonly api: string;
  readonly backoffice: string;
  readonly admin: string;
}

const DEFAULT_URLS: StackUrls = {
  api: 'http://localhost:3000',
  backoffice: 'http://localhost:3001',
  admin: 'http://localhost:3002',
};

const ENV_NAMES: Readonly<Record<keyof StackUrls, string>> = {
  api: 'E2E_API_URL',
  backoffice: 'E2E_BACKOFFICE_URL',
  admin: 'E2E_ADMIN_URL',
};

const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];
const ALLOWED_PROTOCOLS: readonly string[] = ['http:', 'https:'];

/** How long one request may take, and how long to wait between tries. */
const REQUEST_TIMEOUT_MS = 3000;
const RETRY_DELAY_MS = 500;
/** The time the whole stack gets to answer, shared by the API and both consoles. */
const DEFAULT_STACK_TIMEOUT_MS = 15_000;

/** The commands that start and reset the e2e stack (design D3), run from the repository root. */
export const E2E_START_COMMAND =
  'docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml up --build -d --wait';
export const E2E_RESET_COMMAND =
  'docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml down -v';

const STACK_WAIT_ENV = 'E2E_STACK_WAIT_MS';

/**
 * How long setup waits for the stack to answer: E2E_STACK_WAIT_MS, or 15 s when unset.
 * Throws, naming the variable, when it is not a positive whole number of milliseconds.
 */
export function stackWaitMs(env: NodeJS.ProcessEnv = process.env): number {
  const value = env[STACK_WAIT_ENV];
  if (value === undefined || value === '') {
    return DEFAULT_STACK_TIMEOUT_MS;
  }
  const ms = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(ms) || ms <= 0) {
    throw new Error(`${STACK_WAIT_ENV} must be a positive whole number of milliseconds.`);
  }
  return ms;
}

/** The addresses from E2E_API_URL, E2E_BACKOFFICE_URL and E2E_ADMIN_URL, or the localhost defaults. */
export function stackUrls(env: NodeJS.ProcessEnv = process.env): StackUrls {
  const pick = (key: keyof StackUrls): string => {
    const value = env[ENV_NAMES[key]];
    return value === undefined || value === '' ? DEFAULT_URLS[key] : value;
  };
  return { api: pick('api'), backoffice: pick('backoffice'), admin: pick('admin') };
}

/**
 * Throws, before any network call, when any address is not a plain http(s) address on the
 * loopback host, or carries a username or password. The message names the variable, and the
 * host only for a non-loopback host: a URL may carry credentials, which are never echoed.
 */
export function assertLoopback(urls: StackUrls): void {
  for (const key of Object.keys(ENV_NAMES) as (keyof StackUrls)[]) {
    const name = ENV_NAMES[key];
    let parsed: URL;
    try {
      parsed = new URL(urls[key]);
    } catch {
      throw new Error(`Only the local stack may be tested: ${name} is not a valid address.`);
    }
    const host = parsed.hostname;
    if (!LOOPBACK_HOSTS.includes(host)) {
      throw new Error(
        `Only the local stack may be tested: ${name} points at host "${host}", which is not localhost, 127.0.0.1 or [::1].`,
      );
    }
    if (parsed.username !== '' || parsed.password !== '') {
      throw new Error(`Only the local stack may be tested: ${name} must not carry a username or password.`);
    }
    if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) {
      throw new Error(`Only the local stack may be tested: ${name} must be an http or https address.`);
    }
  }
}

function healthPath(key: keyof StackUrls): string {
  return key === 'api' ? '/api/health' : '/sign-in';
}

/** What one attempt found: a 200, or why it was not one (with the original error when there is one). */
type Attempt =
  | { readonly answered: true }
  | { readonly answered: false; readonly reason: string; readonly cause?: unknown };

/** The error at the end of a `cause` chain: undici wraps the socket error in "fetch failed". */
function rootCause(error: unknown): unknown {
  let current = error;
  while (current instanceof Error && current.cause !== undefined) {
    current = current.cause;
  }
  return current;
}

/** A short reason for a failed request: "connection refused", "request timed out", or the error code or message. */
function describeFailure(error: unknown): string {
  const root = rootCause(error);
  if (!(root instanceof Error)) {
    return 'unknown error';
  }
  if (root.name === 'TimeoutError') {
    return 'request timed out';
  }
  const code = 'code' in root ? String(root.code) : '';
  return /ECONNREFUSED/.test(`${code} ${root.message}`) ? 'connection refused' : code || root.message;
}

/** One request to `address`, limited to the time left. A redirect counts as not answering. */
async function answersOnce(address: string, remainingMs: number): Promise<Attempt> {
  try {
    const signal = AbortSignal.timeout(Math.min(remainingMs, REQUEST_TIMEOUT_MS));
    const response = await fetch(address, { signal, redirect: 'manual' });
    return response.status === 200 ? { answered: true } : { answered: false, reason: `HTTP ${String(response.status)}` };
  } catch (cause) {
    return { answered: false, reason: describeFailure(cause), cause };
  }
}

/** Tries `address` until it answers 200 or the deadline passes. Returns the last attempt. */
async function untilAnswering(address: string, deadline: number): Promise<Attempt> {
  let last: Attempt = { answered: false, reason: 'no attempt was made' };
  while (deadline - Date.now() > 0) {
    const remainingMs = deadline - Date.now();
    const attempt = await answersOnce(address, remainingMs);
    if (attempt.answered) {
      return attempt;
    }
    // An attempt the deadline cut short says nothing new: a refusal that was still on its way
    // would otherwise be reported as "request timed out" on a slow runner.
    const cutShort = attempt.reason === 'request timed out' && remainingMs < REQUEST_TIMEOUT_MS;
    if (!(cutShort && !last.answered && last.reason !== 'no attempt was made')) {
      last = attempt;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(RETRY_DELAY_MS, Math.max(deadline - Date.now(), 0))));
  }
  return last;
}

/**
 * Waits for GET /api/health and GET /sign-in on both consoles to answer 200. One deadline of
 * `timeoutMs` is shared by all three, so a slow first address leaves less time for the next.
 * Throws naming the first address that did not, the last thing it saw (an HTTP status or the
 * connection error), and the command that starts the e2e stack. The original error is the cause.
 */
export async function waitForStack(urls: StackUrls, timeoutMs = DEFAULT_STACK_TIMEOUT_MS): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (const key of Object.keys(ENV_NAMES) as (keyof StackUrls)[]) {
    const address = new URL(healthPath(key), urls[key]).toString();
    const last = await untilAnswering(address, deadline);
    if (!last.answered) {
      throw new Error(
        `No 200 from ${address} within ${String(timeoutMs)} ms allowed for the stack (last: ${last.reason}). Start the e2e stack from the repository root:\n${E2E_START_COMMAND}`,
        last.cause === undefined ? undefined : { cause: last.cause },
      );
    }
  }
}
