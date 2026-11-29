import { HTTP_STATUS } from './http-status';

/** Stable error codes carried in every problem details body (RFC 9457). */
export const ProblemCode = {
  ValidationFailed: 'VALIDATION_FAILED',
  AuthenticationRequired: 'AUTHENTICATION_REQUIRED',
  SessionInvalid: 'SESSION_INVALID',
  SessionExpired: 'SESSION_EXPIRED',
  InvalidCredentials: 'INVALID_CREDENTIALS',
  RoleNotAllowed: 'ROLE_NOT_ALLOWED',
  ConsoleNotAllowed: 'CONSOLE_NOT_ALLOWED',
  NotFound: 'NOT_FOUND',
  DuplicateOpenApplication: 'DUPLICATE_OPEN_APPLICATION',
  IdempotencyKeyReused: 'IDEMPOTENCY_KEY_REUSED',
  InvalidStatusTransition: 'INVALID_STATUS_TRANSITION',
  ConcurrentUpdate: 'CONCURRENT_UPDATE',
  AuthorityExceeded: 'AUTHORITY_EXCEEDED',
  SelfApprovalNotAllowed: 'SELF_APPROVAL_NOT_ALLOWED',
  NotApprovable: 'NOT_APPROVABLE',
  OfferNotAvailable: 'OFFER_NOT_AVAILABLE',
  SelfCheckNotAllowed: 'SELF_CHECK_NOT_ALLOWED',
  RetryNotAvailable: 'RETRY_NOT_AVAILABLE',
  RecheckNotAvailable: 'RECHECK_NOT_AVAILABLE',
  TooManySignInAttempts: 'TOO_MANY_SIGN_IN_ATTEMPTS',
  TooManyModeChanges: 'TOO_MANY_MODE_CHANGES',
  DependencyUnavailable: 'DEPENDENCY_UNAVAILABLE',
  InternalError: 'INTERNAL_ERROR',
} as const;
export type ProblemCode = (typeof ProblemCode)[keyof typeof ProblemCode];

export const PROBLEM_CODES: readonly ProblemCode[] = Object.values(ProblemCode);

interface ProblemDefinition {
  readonly status: number;
  readonly title: string;
}

export const PROBLEMS: Readonly<Record<ProblemCode, ProblemDefinition>> = {
  VALIDATION_FAILED: { status: HTTP_STATUS.UnprocessableEntity, title: 'The request has invalid input' },
  AUTHENTICATION_REQUIRED: { status: HTTP_STATUS.Unauthorized, title: 'Sign-in required' },
  SESSION_INVALID: { status: HTTP_STATUS.Unauthorized, title: 'Session is no longer valid' },
  SESSION_EXPIRED: { status: HTTP_STATUS.Unauthorized, title: 'Session expired' },
  INVALID_CREDENTIALS: { status: HTTP_STATUS.Unauthorized, title: 'Sign-in failed' },
  ROLE_NOT_ALLOWED: { status: HTTP_STATUS.Forbidden, title: 'Not allowed for your role' },
  CONSOLE_NOT_ALLOWED: { status: HTTP_STATUS.Forbidden, title: 'Wrong console for this account' },
  NOT_FOUND: { status: HTTP_STATUS.NotFound, title: 'Not found' },
  DUPLICATE_OPEN_APPLICATION: { status: HTTP_STATUS.Conflict, title: 'The applicant already has an open application' },
  IDEMPOTENCY_KEY_REUSED: { status: HTTP_STATUS.Conflict, title: 'Idempotency key already used for a different request' },
  INVALID_STATUS_TRANSITION: { status: HTTP_STATUS.Conflict, title: 'That move is not allowed from the current status' },
  CONCURRENT_UPDATE: { status: HTTP_STATUS.Conflict, title: 'The case was changed by someone else' },
  AUTHORITY_EXCEEDED: { status: HTTP_STATUS.Forbidden, title: 'Above your approval authority' },
  SELF_APPROVAL_NOT_ALLOWED: { status: HTTP_STATUS.Forbidden, title: "You can't decide your own recommendation" },
  NOT_APPROVABLE: { status: HTTP_STATUS.Conflict, title: "This case can't be approved" },
  OFFER_NOT_AVAILABLE: { status: HTTP_STATUS.Conflict, title: 'No offer is available for this case' },
  SELF_CHECK_NOT_ALLOWED: { status: HTTP_STATUS.Forbidden, title: "You can't check your own booking" },
  RETRY_NOT_AVAILABLE: { status: HTTP_STATUS.Conflict, title: "This can't be retried" },
  RECHECK_NOT_AVAILABLE: { status: HTTP_STATUS.Conflict, title: 'Re-check not available' },
  TOO_MANY_SIGN_IN_ATTEMPTS: { status: HTTP_STATUS.TooManyRequests, title: 'Too many sign-in attempts' },
  TOO_MANY_MODE_CHANGES: { status: HTTP_STATUS.TooManyRequests, title: 'Too many mode changes' },
  DEPENDENCY_UNAVAILABLE: { status: HTTP_STATUS.ServiceUnavailable, title: 'A required service is unavailable' },
  INTERNAL_ERROR: { status: HTTP_STATUS.InternalServerError, title: 'Something went wrong' },
};

/** Stable relative URI identifying a problem type, e.g. /problems/role-not-allowed. */
export function problemType(code: ProblemCode): string {
  return `/problems/${code.toLowerCase().replaceAll('_', '-')}`;
}
