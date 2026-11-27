import { APPLICATION_STATUS_LABELS, type ApplicationStatus } from '../api/application-status';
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

  /** `detail` overrides the default wording, for example the case-visibility message (design D8). */
  constructor(role: Role, detail?: string) {
    super(detail ?? `Your role (${ROLE_LABELS[role]}) cannot use this. Sign in with an account that has access.`);
  }
}

/** 404: the id is unknown, or belongs to another tenant (the two read the same on purpose). */
export class NotFoundError extends DomainError {
  readonly code = ProblemCode.NotFound;

  constructor(detail = 'No case with this id. Check the link or open it from the case list.') {
    super(detail);
  }
}

export class DependencyUnavailableError extends DomainError {
  readonly code = ProblemCode.DependencyUnavailable;

  constructor(dependency: string, options?: ErrorOptions) {
    super(`The ${dependency} is unavailable. Try again shortly.`, options);
  }
}

/** 409: the applicant already has an open application for this product. The detail names the applicant and case. */
export class DuplicateOpenApplicationError extends DomainError {
  readonly code = ProblemCode.DuplicateOpenApplication;

  constructor(
    applicantName: string,
    productName: string,
    reference: string,
    readonly openApplicationId: string,
  ) {
    super(`${applicantName} already has an open ${productName} application (${reference}).`);
  }
}

/** 409: the Idempotency-Key was used before for a different body or by a different user. */
export class IdempotencyKeyReusedError extends DomainError {
  readonly code = ProblemCode.IdempotencyKeyReused;

  constructor() {
    super('This Idempotency-Key was already used for a different request. Start again with a new key.');
  }
}

/** 409: the move is not in the transition table for this release. */
export class InvalidStatusTransitionError extends DomainError {
  readonly code = ProblemCode.InvalidStatusTransition;

  constructor(from: ApplicationStatus | null, to: ApplicationStatus) {
    const start = from === null ? 'A new case' : `A case that is "${APPLICATION_STATUS_LABELS[from]}"`;
    super(`${start} cannot move to "${APPLICATION_STATUS_LABELS[to]}". Reload the case to see what can be done.`);
  }
}

/** 409: another move changed the case first. */
export class ConcurrentUpdateError extends DomainError {
  readonly code = ProblemCode.ConcurrentUpdate;

  constructor() {
    super('Someone else changed this case just now. Reload the case and try again.');
  }
}
