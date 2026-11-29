import type { ServiceUnavailableCause } from '../api/applications';
import { APPLICATION_STATUS_LABELS, type ApplicationStatus } from '../api/application-status';
import { BOOKING_MESSAGES, type RetryBlockingCause } from '../api/booking';
import type { FieldError } from '../api/contracts';
import { INPUT_MESSAGES } from '../api/limits';
import { ProblemCode } from '../api/problem-codes';
import { RECHECK_MESSAGES, recheckUnavailableText } from '../api/recheck';
import { REVIEW_MESSAGES } from '../api/review';
import { ROLE_LABELS, type Role } from '../api/roles';
import { SIMULATED_SERVICE_MODE_MESSAGES } from '../api/simulated-service-modes';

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

/**
 * 503: a simulated service (core banking, e-signature) gave no answer in time or failed at once. The
 * detail names the service as simulated and the cause, says what was left undone and to try again,
 * for example "Core banking (simulated) is unavailable (outage). No offer was prepared. Try again shortly."
 */
export class SimulatedServiceUnavailableError extends DomainError {
  readonly code = ProblemCode.DependencyUnavailable;

  /**
   * @param serviceLabel How staff call the service, for example "Core banking".
   * @param unavailableCause Why it gave no answer.
   * @param consequence What was left undone, one sentence, for example "No offer was prepared."
   */
  constructor(
    serviceLabel: string,
    readonly unavailableCause: ServiceUnavailableCause,
    consequence: string,
  ) {
    super(`${serviceLabel} (simulated) is unavailable (${unavailableCause}). ${consequence} Try again shortly.`);
  }
}

/**
 * 503: the simulated service a loan officer asked to re-check is still down (outage, or no answer in time).
 * Same code as {@link SimulatedServiceUnavailableError}, but the detail says the re-check changed nothing:
 * "Credit bureau (simulated) is still unavailable (outage). Nothing was changed. Try again when it is back."
 */
export class RecheckServiceUnavailableError extends DomainError {
  readonly code = ProblemCode.DependencyUnavailable;

  /**
   * @param serviceLabel How staff call the service, for example "Credit bureau".
   * @param unavailableCause Why it gave no answer.
   */
  constructor(
    serviceLabel: string,
    readonly unavailableCause: ServiceUnavailableCause,
  ) {
    super(recheckUnavailableText(serviceLabel, unavailableCause));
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

/** 403: the amount or grade is outside the approver's authority. `detail` names it (REVIEW_MESSAGES.*Detail). */
export class AuthorityExceededError extends DomainError {
  readonly code = ProblemCode.AuthorityExceeded;

  constructor(detail: string) {
    super(detail);
  }
}

/** 403: the approver made the recommendation they are deciding. */
export class SelfApprovalNotAllowedError extends DomainError {
  readonly code = ProblemCode.SelfApprovalNotAllowed;

  constructor() {
    super(REVIEW_MESSAGES.selfApproval);
  }
}

/** 409: the case can't be recommended or approved for an offer. `detail` says why (NOT_APPROVABLE_TEXT). */
export class NotApprovableError extends DomainError {
  readonly code = ProblemCode.NotApprovable;

  constructor(detail: string) {
    super(detail);
  }
}

/** 409: no offer can be prepared or accepted for this case. `detail` says why. */
export class OfferNotAvailableError extends DomainError {
  readonly code = ProblemCode.OfferNotAvailable;

  constructor(detail: string) {
    super(detail);
  }
}

/** 403: the user who submitted the booking tried to check it. Compared by user id, whatever role they hold now. */
export class SelfCheckNotAllowedError extends DomainError {
  readonly code = ProblemCode.SelfCheckNotAllowed;

  constructor() {
    super(BOOKING_MESSAGES.selfCheck);
  }
}

/** 409: the latest attempt was refused or didn't match, so a retry can't fix it. The detail names the cause and says to escalate. */
export class RetryNotAvailableError extends DomainError {
  readonly code = ProblemCode.RetryNotAvailable;

  constructor(readonly blockingCause: RetryBlockingCause) {
    super(BOOKING_MESSAGES.retryNotAvailable(blockingCause));
  }
}

/**
 * 409: the case is not REFERRED, or its current decision did not record the named service as unavailable
 * (decision-recheck: "Only a loan officer re-checks, only an outage referral, from the current version").
 */
export class RecheckNotAvailableError extends DomainError {
  readonly code = ProblemCode.RecheckNotAvailable;

  constructor() {
    super(RECHECK_MESSAGES.notAvailable);
  }
}

/**
 * 429: the administrator sent more mode changes than the limit allows (simulated-service-modes spec).
 * Nothing was changed or recorded. `retryAfterSeconds` is sent as the `Retry-After` header.
 */
export class TooManyModeChangesError extends DomainError {
  readonly code = ProblemCode.TooManyModeChanges;

  constructor(readonly retryAfterSeconds: number) {
    super(SIMULATED_SERVICE_MODE_MESSAGES.tooManyChanges(retryAfterSeconds));
  }
}
