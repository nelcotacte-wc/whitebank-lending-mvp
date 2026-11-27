import type { FieldError } from '../api/contracts';
import { INPUT_MESSAGES } from '../api/limits';
import { ProblemCode } from '../api/problem-codes';
import { ROLE_LABELS, type Role } from '../api/roles';

/**
 * Base for every error the API reports on purpose. The problem-details filter
 * maps `code` to the HTTP status; `detail` is safe to show to the user.
 */
export abstract class DomainError extends Error {
  abstract readonly code: ProblemCode;

  constructor(
    readonly detail: string,
    options?: ErrorOptions,
  ) {
    super(detail, options);
    this.name = new.target.name;
  }
}

export class ValidationFailedError extends DomainError {
  readonly code = ProblemCode.ValidationFailed;

  constructor(
    readonly fieldErrors: readonly FieldError[],
    detail = INPUT_MESSAGES.invalidInput,
  ) {
    super(detail);
  }
}

export class AuthenticationRequiredError extends DomainError {
  readonly code = ProblemCode.AuthenticationRequired;

  constructor() {
    super('Sign in to continue.');
  }
}

export class RoleNotAllowedError extends DomainError {
  readonly code = ProblemCode.RoleNotAllowed;

  constructor(role: Role) {
    super(`Your role (${ROLE_LABELS[role]}) cannot use this. Sign in with an account that has access.`);
  }
}

export class DependencyUnavailableError extends DomainError {
  readonly code = ProblemCode.DependencyUnavailable;

  constructor(dependency: string, options?: ErrorOptions) {
    super(`The ${dependency} is unavailable. Try again shortly.`, options);
  }
}
