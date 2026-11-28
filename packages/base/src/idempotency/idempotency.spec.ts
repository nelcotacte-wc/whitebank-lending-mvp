import { IdempotencyKeyReusedError } from '@whitebank-lending-mvp/core';
import { QueryFailedError } from 'typeorm';
import { assertReplay, canonicalJson, fingerprintOf, isUniqueViolationOn } from './index';

describe('canonicalJson', () => {
  it('sorts object keys at every depth and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1], c: null } })).toBe('{"a":{"c":null,"d":[3,1]},"b":1}');
  });
});

describe('fingerprintOf', () => {
  it('is a SHA-256 hex digest that ignores key order', () => {
    expect(fingerprintOf({ a: 1, b: 2 })).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprintOf({ b: 2, a: 1 })).toBe(fingerprintOf({ a: 1, b: 2 }));
  });

  it('differs when a value differs', () => {
    expect(fingerprintOf({ a: 1 })).not.toBe(fingerprintOf({ a: 2 }));
  });
});

describe('assertReplay', () => {
  const stored = { userId: 'user-1', fingerprint: 'abc' };

  it('returns for the same user and the same fingerprint', () => {
    expect(() => assertReplay(stored, { userId: 'user-1', fingerprint: 'abc' })).not.toThrow();
  });

  it('refuses another user', () => {
    expect(() => assertReplay(stored, { userId: 'user-2', fingerprint: 'abc' })).toThrow(IdempotencyKeyReusedError);
  });

  it('refuses another body', () => {
    expect(() => assertReplay(stored, { userId: 'user-1', fingerprint: 'def' })).toThrow(IdempotencyKeyReusedError);
  });
});

describe('isUniqueViolationOn', () => {
  const failure = (driverError: object): QueryFailedError => new QueryFailedError('insert', [], driverError as Error);

  it('is true for a unique violation on a named constraint', () => {
    expect(isUniqueViolationOn(failure({ code: '23505', constraint: 'k' }), ['j', 'k'])).toBe(true);
  });

  it('is false for another constraint, another error code or another kind of error', () => {
    expect(isUniqueViolationOn(failure({ code: '23505', constraint: 'z' }), ['k'])).toBe(false);
    expect(isUniqueViolationOn(failure({ code: '23503', constraint: 'k' }), ['k'])).toBe(false);
    expect(isUniqueViolationOn(new Error('boom'), ['k'])).toBe(false);
  });
});
