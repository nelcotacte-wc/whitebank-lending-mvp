import { ProblemCode } from '@whitebank-lending-mvp/core/api';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as ApiClient from './api-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { homeFor } from '@/test-support/application-fixtures';

vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('./api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
}));

import { ApiProblem, getConsoleHome } from './api-client';
import { loadConsoleHome } from './console-home';

const homeMock = vi.mocked(getConsoleHome);

beforeEach(() => homeMock.mockReset());

describe('loadConsoleHome', () => {
  it('returns the home the API sent', async () => {
    const home = homeFor('approver', []);
    homeMock.mockResolvedValue(home);

    await expect(loadConsoleHome()).resolves.toEqual(home);
  });

  it('returns the API refusal instead of throwing it, and still throws anything else', async () => {
    const problem = new ApiProblem(401, ProblemCode.AuthenticationRequired, 'Sign in.');
    homeMock.mockRejectedValueOnce(problem);
    await expect(loadConsoleHome()).resolves.toBe(problem);

    homeMock.mockRejectedValueOnce(new Error('boom'));
    await expect(loadConsoleHome()).rejects.toThrow('boom');
  });
});

describe('one home read per render', () => {
  // React's `cache` only shares a call made through the same function, so the frame and the case page must both use it.
  it.each(['app/console-frame.tsx', 'app/(console)/cases/[id]/page.tsx', 'app/(console)/cases/page.tsx', 'app/(console)/applications/new/page.tsx'])('%s reads the home through loadConsoleHome, not getConsoleHome', (file) => {
    const source = readFileSync(join(__dirname, '..', file), 'utf8');

    expect(source).toContain("from '@/lib/console-home'");
    expect(source).not.toMatch(/\bgetConsoleHome\b/);
  });
});
