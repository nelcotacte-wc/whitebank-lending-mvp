import { PROBLEM_CODES, type ProblemCode } from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';

export interface ProblemBody {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  code: string;
  requestId?: string;
  errors?: { field: string; message: string }[];
  [key: string]: unknown;
}

export const PROBLEM_CONTENT_TYPE = /^application\/problem\+json\b/;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Asserts the api-errors contract on one response and returns the body. */
export function expectProblem(response: Response, status: number, code: ProblemCode): ProblemBody {
  expect(response.status).toBe(status);
  expect(response.headers['content-type']).toMatch(PROBLEM_CONTENT_TYPE);
  const body = response.body as ProblemBody;
  expect(body.status).toBe(status);
  expect(body.code).toBe(code);
  for (const field of ['type', 'title', 'detail', 'instance'] as const) {
    expect(typeof body[field]).toBe('string');
    expect(body[field].length).toBeGreaterThan(0);
  }
  expect(PROBLEM_CODES).toContain(body.code);
  return body;
}

/** Names of the fields listed in a 422 body. */
export function invalidFields(body: ProblemBody): string[] {
  return (body.errors ?? []).map((entry) => entry.field);
}

/** Anything that must never reach a client or a log: stack frames, SQL, file paths, connection details. */
export const INTERNALS_PATTERN =
  /node_modules|\.ts:\d+|\.js:\d+|\bat\s+\S+\s+\(|\bSELECT\b|\bFROM\b|staff_users|QueryFailed|TypeORM|typeorm|postgres|whitebank-dev-only|localhost|5433/;
