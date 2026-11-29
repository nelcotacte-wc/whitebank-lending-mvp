import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONSOLE_ROLES, CONSOLES, consoleForRole } from './consoles';
import { ENVIRONMENTS, isEnvironment } from './environment';
import { INPUT_MESSAGES, MAX_EMAIL_LENGTH, MAX_PASSWORD_BYTES } from './limits';
import { PROBLEM_CODES, PROBLEMS, problemType } from './problem-codes';
import { ROLE_LABELS, ROLES } from './roles';

describe('problem codes', () => {
  it.each(PROBLEM_CODES)('%s has a status, a title and a /problems/ type', (code) => {
    expect(PROBLEMS[code].status).toBeGreaterThanOrEqual(400);
    expect(PROBLEMS[code].title.length).toBeGreaterThan(0);
    expect(problemType(code)).toMatch(/^\/problems\/[a-z]+(-[a-z]+)*$/);
  });

  it('maps codes to the statuses in design D6', () => {
    expect(PROBLEMS.VALIDATION_FAILED.status).toBe(422);
    expect(PROBLEMS.INVALID_CREDENTIALS.status).toBe(401);
    expect(PROBLEMS.ROLE_NOT_ALLOWED.status).toBe(403);
    expect(PROBLEMS.CONSOLE_NOT_ALLOWED.status).toBe(403);
    expect(PROBLEMS.TOO_MANY_SIGN_IN_ATTEMPTS.status).toBe(429);
    expect(PROBLEMS.TOO_MANY_MODE_CHANGES).toEqual({ status: 429, title: 'Too many mode changes' });
    expect(PROBLEMS.DEPENDENCY_UNAVAILABLE.status).toBe(503);
    expect(PROBLEMS.RECHECK_NOT_AVAILABLE).toEqual({ status: 409, title: 'Re-check not available' });
    expect(problemType('ROLE_NOT_ALLOWED')).toBe('/problems/role-not-allowed');
  });

  it.each([
    ['DUPLICATE_OPEN_APPLICATION', '/problems/duplicate-open-application'],
    ['IDEMPOTENCY_KEY_REUSED', '/problems/idempotency-key-reused'],
    ['INVALID_STATUS_TRANSITION', '/problems/invalid-status-transition'],
    ['CONCURRENT_UPDATE', '/problems/concurrent-update'],
    ['NOT_APPROVABLE', '/problems/not-approvable'],
    ['OFFER_NOT_AVAILABLE', '/problems/offer-not-available'],
    ['RETRY_NOT_AVAILABLE', '/problems/retry-not-available'],
    ['RECHECK_NOT_AVAILABLE', '/problems/recheck-not-available'],
  ] as const)('%s is a 409 with its own type', (code, type) => {
    expect(PROBLEMS[code].status).toBe(409);
    expect(problemType(code)).toBe(type);
  });

  it.each([
    ['AUTHORITY_EXCEEDED', '/problems/authority-exceeded', 'Above your approval authority'],
    ['SELF_APPROVAL_NOT_ALLOWED', '/problems/self-approval-not-allowed', "You can't decide your own recommendation"],
    ['SELF_CHECK_NOT_ALLOWED', '/problems/self-check-not-allowed', "You can't check your own booking"],
  ] as const)('%s is a 403 with its own type and title', (code, type, title) => {
    expect(PROBLEMS[code].status).toBe(403);
    expect(PROBLEMS[code].title).toBe(title);
    expect(problemType(code)).toBe(type);
  });
});

describe('booking problem codes (loan-booking spec)', () => {
  it('titles RETRY_NOT_AVAILABLE as the spec does', () => {
    expect(PROBLEMS.RETRY_NOT_AVAILABLE.title).toBe("This can't be retried");
  });
});

describe('roles and consoles', () => {
  it.each(ROLES)('%s belongs to exactly one console, the one consoleForRole names', (role) => {
    const consoles = CONSOLES.filter((console) => CONSOLE_ROLES[console].includes(role));
    expect(consoles).toEqual([consoleForRole(role)]);
    expect(ROLE_LABELS[role].length).toBeGreaterThan(0);
  });
});

describe('the api subpath', () => {
  const folder = __dirname;
  const sources = readdirSync(folder).filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'));

  it.each(sources)('%s imports nothing framework-specific or from outside api/', (file) => {
    const imports = [...readFileSync(join(folder, file), 'utf8').matchAll(/from '([^']+)'/g)].map((match) => match[1]);
    for (const specifier of imports) {
      expect(specifier).toMatch(/^\.\/[a-z-]+$/);
    }
  });
});

describe('shared limits and environment', () => {
  it('names the sign-in limits once, with messages that quote them', () => {
    expect(MAX_EMAIL_LENGTH).toBe(254);
    expect(MAX_PASSWORD_BYTES).toBe(72);
    expect(INPUT_MESSAGES.passwordTooLong).toContain('72');
    expect(INPUT_MESSAGES.emailTooLong).toContain('254');
  });

  it('recognises only the three environments', () => {
    expect(ENVIRONMENTS).toEqual(['development', 'test', 'production']);
    expect(isEnvironment('production')).toBe(true);
    expect(isEnvironment('staging')).toBe(false);
    expect(isEnvironment(undefined)).toBe(false);
  });
});
