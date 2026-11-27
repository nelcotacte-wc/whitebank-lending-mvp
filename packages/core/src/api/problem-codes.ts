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
  TooManySignInAttempts: 'TOO_MANY_SIGN_IN_ATTEMPTS',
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
  TOO_MANY_SIGN_IN_ATTEMPTS: { status: HTTP_STATUS.TooManyRequests, title: 'Too many sign-in attempts' },
  DEPENDENCY_UNAVAILABLE: { status: HTTP_STATUS.ServiceUnavailable, title: 'A required service is unavailable' },
  INTERNAL_ERROR: { status: HTTP_STATUS.InternalServerError, title: 'Something went wrong' },
};

/** Stable relative URI identifying a problem type, e.g. /problems/role-not-allowed. */
export function problemType(code: ProblemCode): string {
  return `/problems/${code.toLowerCase().replaceAll('_', '-')}`;
}
