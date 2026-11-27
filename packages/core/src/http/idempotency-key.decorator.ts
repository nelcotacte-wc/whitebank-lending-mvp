import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { IDEMPOTENCY_KEY_HEADER } from '../api/http-headers';
import { INPUT_MESSAGES } from '../api/limits';
import { ValidationFailedError } from '../errors/domain-error';
import { UUID_PATTERN } from './request-id';

interface RequestWithHeaders {
  headers: Record<string, string | string[] | undefined>;
}

/**
 * Reads the Idempotency-Key header value: a UUID, or a 422 with a field error
 * for "Idempotency-Key". Returned lower-cased so the same key always compares equal.
 */
export function parseIdempotencyKey(header: string | string[] | undefined): string {
  if (header === undefined || header === '') {
    throw new ValidationFailedError([{ field: IDEMPOTENCY_KEY_HEADER, message: INPUT_MESSAGES.idempotencyKeyRequired }]);
  }
  if (typeof header !== 'string' || !UUID_PATTERN.test(header)) {
    throw new ValidationFailedError([{ field: IDEMPOTENCY_KEY_HEADER, message: INPUT_MESSAGES.idempotencyKeyInvalid }]);
  }
  return header.toLowerCase();
}

/**
 * Injects the validated Idempotency-Key header. Used by every endpoint that
 * must be safe to repeat: submit, approve, book and disburse.
 */
export const IdempotencyKey = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const request = context.switchToHttp().getRequest<RequestWithHeaders>();
  return parseIdempotencyKey(request.headers[IDEMPOTENCY_KEY_HEADER.toLowerCase()]);
});
