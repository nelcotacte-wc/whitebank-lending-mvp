import type { ExecutionContext } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { ValidationFailedError } from '../errors/domain-error';
import { IdempotencyKey, parseIdempotencyKey } from './idempotency-key.decorator';

const KEY = '3f0d5c6e-7b1a-4e55-9c1e-5d2f6a7b8c90'; // gitleaks:allow

describe('parseIdempotencyKey', () => {
  const failure = (header: string | string[] | undefined): ValidationFailedError => {
    try {
      parseIdempotencyKey(header);
    } catch (error) {
      return error as ValidationFailedError;
    }
    throw new Error('Expected a ValidationFailedError');
  };

  it('refuses a missing header with a field error for "Idempotency-Key"', () => {
    const error = failure(undefined);
    expect(error).toBeInstanceOf(ValidationFailedError);
    expect(error.fieldErrors).toEqual([{ field: 'Idempotency-Key', message: 'Send an Idempotency-Key header holding a UUID.' }]);
  });

  it('refuses an empty header as missing', () => {
    expect(failure('').fieldErrors[0]?.message).toBe('Send an Idempotency-Key header holding a UUID.');
  });

  it.each(['not-a-uuid', '12345', '3f0d5c6e7b1a4e559c1e5d2f6a7b8c90', `${KEY} `, `${KEY}-extra`])(
    'refuses "%s" as not a UUID',
    (value) => {
      expect(failure(value).fieldErrors).toEqual([{ field: 'Idempotency-Key', message: 'The Idempotency-Key must be a UUID.' }]);
    },
  );

  it('refuses a header sent twice', () => {
    expect(failure([KEY, KEY]).fieldErrors[0]?.field).toBe('Idempotency-Key');
  });

  it('accepts a UUID and returns it lower-cased', () => {
    expect(parseIdempotencyKey(KEY)).toBe(KEY);
    expect(parseIdempotencyKey(KEY.toUpperCase())).toBe(KEY);
  });
});

describe('@IdempotencyKey()', () => {
  class Sample {
    handler(@IdempotencyKey() _key: string): void {}
  }

  function resolve(headers: Record<string, string | string[] | undefined>): unknown {
    const metadata = Reflect.getMetadata(ROUTE_ARGS_METADATA, Sample, 'handler') as Record<
      string,
      { factory: (data: unknown, context: ExecutionContext) => unknown }
    >;
    const [entry] = Object.values(metadata);
    const context = { switchToHttp: () => ({ getRequest: () => ({ headers }) }) } as unknown as ExecutionContext;
    return entry?.factory(undefined, context);
  }

  it('reads the idempotency-key header (Express lower-cases header names)', () => {
    expect(resolve({ 'idempotency-key': KEY })).toBe(KEY);
  });

  it('raises the validation error when the header is missing', () => {
    expect(() => resolve({})).toThrow(ValidationFailedError);
  });

  it('raises the validation error when the header is not a UUID', () => {
    expect(() => resolve({ 'idempotency-key': 'abc' })).toThrow(ValidationFailedError);
  });
});
