import { type ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import type { FieldError } from '../api/contracts';
import { HTTP_STATUS } from '../api/http-status';
import { INPUT_MESSAGES } from '../api/limits';
import { ValidationFailedError } from '../errors/domain-error';

const NOT_ACCEPTED = INPUT_MESSAGES.fieldNotAccepted;

/** Keys class-transformer skips, so whitelist validation would never see them. */
const FORBIDDEN_OWN_KEYS = ['__proto__', 'constructor', 'prototype'] as const;

/**
 * Unknown fields rejected, failures are 422 with `errors[]`. Own `__proto__`,
 * `constructor` and `prototype` keys are refused before transformation, because
 * class-transformer silently drops them.
 */
export class StrictValidationPipe extends ValidationPipe {
  constructor() {
    super({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      errorHttpStatusCode: HTTP_STATUS.UnprocessableEntity,
      exceptionFactory: (errors: ValidationError[]) => new ValidationFailedError(toFieldErrors(errors)),
    });
  }

  override transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    if (metadata.type === 'body') {
      rejectForbiddenKeys(value);
    }
    return super.transform(value, metadata);
  }
}

/** The global validation pipe. */
export function createValidationPipe(): ValidationPipe {
  return new StrictValidationPipe();
}

function rejectForbiddenKeys(value: unknown): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return;
  }
  const fields = FORBIDDEN_OWN_KEYS.filter((key) => Object.hasOwn(value, key)).map((field) => ({
    field,
    message: NOT_ACCEPTED,
  }));
  if (fields.length > 0) {
    throw new ValidationFailedError(fields);
  }
}

export function toFieldErrors(errors: readonly ValidationError[], parentPath = ''): FieldError[] {
  return errors.flatMap((error) => {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {})
      .slice(0, 1)
      .map((message) => ({ field, message: normaliseMessage(message, error.property) }));
    return [...own, ...toFieldErrors(error.children ?? [], field)];
  });
}

function normaliseMessage(message: string, property: string): string {
  return message === `property ${property} should not exist` ? NOT_ACCEPTED : message;
}
