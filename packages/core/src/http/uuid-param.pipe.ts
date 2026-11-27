import { type ArgumentMetadata, Injectable, type PipeTransform } from '@nestjs/common';
import { INPUT_MESSAGES } from '../api/limits';
import { ValidationFailedError } from '../errors/domain-error';
import { UUID_PATTERN } from './request-id';

/**
 * Checks a path parameter is a UUID, or raises a 422 VALIDATION_FAILED with a
 * field error named after the parameter. Use as `@Param('id', UuidParamPipe)`.
 * Returned lower-cased so the same id always compares equal.
 */
@Injectable()
export class UuidParamPipe implements PipeTransform<unknown, string> {
  transform(value: unknown, metadata: Pick<ArgumentMetadata, 'data'>): string {
    if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
      throw new ValidationFailedError([{ field: metadata.data ?? 'id', message: INPUT_MESSAGES.idInvalid }]);
    }
    return value.toLowerCase();
  }
}
