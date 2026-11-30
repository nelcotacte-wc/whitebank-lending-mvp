import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { errors, expect, type Page } from '@playwright/test';
import { stackUrls } from '../harness/preflight';
import { FIRST_PAGE_HEADING } from './shell';
import { type ConsoleName, type SeededUser } from './users';

const PASSWORD_VARIABLE = 'SEED_DEMO_PASSWORD';

/** Where saved sessions go. The folder is git-ignored. */
export const AUTH_DIR = join(import.meta.dirname, '..', '.auth');

/** The saved session file for a user. */
export function authFile(user: SeededUser): string {
  return join(AUTH_DIR, `${user.key}.json`);
}

/** The console's base address from the stack addresses. */
export function consoleUrl(consoleName: ConsoleName): string {
  const urls = stackUrls();
  return consoleName === 'admin' ? urls.admin : urls.backoffice;
}

function repositoryRoot(): string {
  let folder = import.meta.dirname;
  while (!existsSync(join(folder, 'pnpm-workspace.yaml'))) {
    const parent = dirname(folder);
    if (parent === folder) {
      throw new Error('Could not find the repository root (pnpm-workspace.yaml)');
    }
    folder = parent;
  }
  return folder;
}

/** The value of one KEY=value line in an env file, or undefined. Does not touch process.env. */
function readEnvFileValue(file: string, key: string): string | undefined {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match?.[1] === key) {
      return (match[2] ?? '').replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return undefined;
}

/**
 * The seeded demo password: SEED_DEMO_PASSWORD from the environment, else from the
 * repository's .env.example (never .env). The error names the variable and never a value.
 */
export function demoPassword(): string {
  const fromEnv = process.env[PASSWORD_VARIABLE];
  if (fromEnv !== undefined && fromEnv !== '') {
    return fromEnv;
  }
  const example = join(repositoryRoot(), '.env.example');
  const fromFile = existsSync(example) ? readEnvFileValue(example, PASSWORD_VARIABLE) : undefined;
  if (fromFile === undefined || fromFile === '') {
    throw new Error(`${PASSWORD_VARIABLE} is not set in the environment or in .env.example.`);
  }
  return fromFile;
}

/** Throws, naming the variable and never a value, when the demo password is not available. */
export function assertDemoPasswordAvailable(): void {
  demoPassword();
}

/** How long a sign-in may take to either leave /sign-in or show an alert. */
const SIGN_IN_SETTLE_TIMEOUT_MS = 15_000;
/** How long to look for the Password field to clear it. Short: a field that is gone needs no clearing. */
const CLEAR_PASSWORD_TIMEOUT_MS = 2000;

/**
 * Sets the password without a titled step. Playwright titles `fill` as `Fill "<value>"` and the
 * HTML report keeps that title even for a passing test. A `locator.evaluate` step carries no
 * arguments in its title. The native setter plus a bubbling `input` event is what
 * react-hook-form listens for. Throws, never naming the value, when the field has no value
 * setter or does not hold the value afterwards. Pass an empty string to clear the field.
 */
export async function typePassword(page: Page, password: string, timeout?: number): Promise<void> {
  await page.getByLabel('Password').evaluate(
    (input, value) => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      if (descriptor?.set === undefined || !(input instanceof HTMLInputElement)) {
        throw new Error('The Password field has no value setter.');
      }
      descriptor.set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (input.value !== value) {
        throw new Error('The Password field does not hold the value that was set.');
      }
    },
    password,
    timeout === undefined ? {} : { timeout },
  );
}

/**
 * Clears the Password field if it is still on the page. If the page moved on before the field
 * could be found, no password is left on it, so a timeout is not an error. Anything else is.
 */
async function clearPasswordIfStillShown(page: Page): Promise<void> {
  try {
    await typePassword(page, '', CLEAR_PASSWORD_TIMEOUT_MS);
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) {
      throw error;
    }
  }
}

/**
 * Opens the console's sign-in page, fills "Email" and "Password" and presses "Sign in". Then it
 * waits (a plain wait, so no failure carries a page snapshot) until the page leaves /sign-in or
 * shows an alert. A page that stays on /sign-in has its Password field cleared before this
 * returns, so no failure's error context captures the password. The caller says what it
 * expects. Run it only where the trace is off, so no kept trace holds the password.
 */
export async function signIn(page: Page, user: SeededUser, consoleName: ConsoleName = user.console): Promise<void> {
  await page.goto(new URL('/sign-in', consoleUrl(consoleName)).toString());
  await page.getByLabel('Email').fill(user.email);
  await typePassword(page, demoPassword());
  await page.getByRole('button', { name: 'Sign in' }).click();
  // The page decides in one step which it is, so the answer cannot lag behind the page's own URL.
  const settled = await page.waitForFunction(
    () => {
      if (!location.pathname.startsWith('/sign-in')) {
        return 'left';
      }
      // Only an alert inside the form counts: Next's route announcer is an alert on every page.
      return document.querySelector('form [role="alert"]') !== null ? 'alert' : false;
    },
    undefined,
    { timeout: SIGN_IN_SETTLE_TIMEOUT_MS },
  );
  if ((await settled.jsonValue()) === 'alert') {
    await clearPasswordIfStillShown(page);
  }
}

/**
 * Signs in to the user's own console and waits for its first page: the heading "Cases" (staff) or "Simulated
 * services" (admin) inside `main`. The shell's name and "Sign out" are not waited for here: below 768 px they sit in
 * the closed menu.
 */
export async function signInToFirstPage(page: Page, user: SeededUser): Promise<void> {
  await signIn(page, user);
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: FIRST_PAGE_HEADING[user.console] })).toBeVisible();
}
