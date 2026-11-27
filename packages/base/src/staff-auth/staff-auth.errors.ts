import { CONSOLE_LABELS, type Console, DomainError, ProblemCode } from '@whitebank-lending-mvp/core';

export class InvalidCredentialsError extends DomainError {
  readonly code = ProblemCode.InvalidCredentials;

  constructor() {
    super('The email or password is incorrect.');
  }
}

export class ConsoleNotAllowedError extends DomainError {
  readonly code = ProblemCode.ConsoleNotAllowed;

  constructor(rightConsole: Console, rightConsoleUrl: string) {
    super(`This account uses the ${CONSOLE_LABELS[rightConsole]} at ${rightConsoleUrl}.`);
  }
}

export class SessionExpiredError extends DomainError {
  readonly code = ProblemCode.SessionExpired;

  constructor() {
    super('Your session expired. Sign in again.');
  }
}

export class SessionInvalidError extends DomainError {
  readonly code = ProblemCode.SessionInvalid;

  constructor(options?: ErrorOptions) {
    super('Your session is no longer valid. Sign in again.', options);
  }
}
