import { ProblemCode } from '@whitebank-lending-mvp/core/api';
import { describe, expect, it } from 'vitest';
import { ApiProblem } from '@/lib/api-client';
import { loadOrProblem } from './load-or-problem';

describe('loadOrProblem', () => {
  it('returns what the call returns', async () => {
    await expect(loadOrProblem(() => Promise.resolve({ ok: 1 }))).resolves.toEqual({ ok: 1 });
  });

  it('returns the API refusal instead of throwing it', async () => {
    const problem = new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Your role cannot use this.');

    await expect(loadOrProblem(() => Promise.reject(problem))).resolves.toBe(problem);
  });

  it('lets an unexpected error reach the error boundary', async () => {
    await expect(loadOrProblem(() => Promise.reject(new TypeError('boom')))).rejects.toThrow('boom');
  });
});
