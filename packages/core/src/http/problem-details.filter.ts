import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { FieldError } from '../api/contracts';
import { CLIENT_ERROR_MAX, CLIENT_ERROR_MIN, HTTP_STATUS } from '../api/http-status';
import { INPUT_MESSAGES } from '../api/limits';
import { ProblemCode } from '../api/problem-codes';
import { DomainError, DuplicateOpenApplicationError, ValidationFailedError } from '../errors/domain-error';
import { buildProblem, PROBLEM_CONTENT_TYPE } from './problem-details';

interface RequestLike {
  url: string;
  originalUrl?: string;
  requestId?: string;
}

interface ResponseLike {
  status(code: number): unknown;
  setHeader(name: string, value: string): unknown;
  json(body: unknown): unknown;
}

interface Classified {
  readonly code: ProblemCode;
  readonly detail: string;
  readonly errors?: readonly FieldError[];
  readonly openApplicationId?: string;
}

const DETAILS = {
  invalidRequest: 'The request could not be read. Send a valid JSON body with the expected fields.',
  authenticationRequired: 'Sign in to continue.',
  roleNotAllowed: 'Your role cannot use this.',
  notFound: 'There is nothing at this address.',
  dependencyUnavailable: 'A required service is unavailable. Try again shortly.',
  internal: 'Something went wrong on our side. Try again, and quote the request id if it keeps happening.',
} as const;

/**
 * Maps every error to RFC 9457 problem details with a stable code (design D6).
 * Unknown errors become INTERNAL_ERROR; only their name, message and stack are
 * logged, never the raw object (which may carry query parameters).
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<RequestLike>();
    const response = http.getResponse<ResponseLike>();
    const requestId = request.requestId ?? 'unknown';
    const classified = classify(exception);

    if (classified.code === ProblemCode.InternalError) {
      this.logUnexpected(exception, requestId);
    }

    const problem = buildProblem({
      ...classified,
      instance: (request.originalUrl ?? request.url).split('?')[0] ?? '/',
      requestId,
    });
    response.status(problem.status);
    response.setHeader('Content-Type', PROBLEM_CONTENT_TYPE);
    response.json(problem);
  }

  private logUnexpected(exception: unknown, requestId: string): void {
    if (exception instanceof Error) {
      this.logger.error(
        { message: 'Unhandled error', requestId, errorName: exception.name, errorMessage: exception.message },
        exception.stack,
      );
      return;
    }
    this.logger.error({ message: 'Unhandled non-error value', requestId, valueType: typeof exception });
  }
}

function classify(exception: unknown): Classified {
  if (exception instanceof ValidationFailedError) {
    return { code: exception.code, detail: exception.detail, errors: exception.fieldErrors };
  }
  if (exception instanceof DuplicateOpenApplicationError) {
    return { code: exception.code, detail: exception.detail, openApplicationId: exception.openApplicationId };
  }
  if (exception instanceof DomainError) {
    return { code: exception.code, detail: exception.detail };
  }
  if (exception instanceof HttpException) {
    return classifyHttpStatus(exception.getStatus());
  }
  const clientStatus = clientErrorStatus(exception);
  if (clientStatus !== undefined) {
    return classifyHttpStatus(clientStatus);
  }
  return { code: ProblemCode.InternalError, detail: DETAILS.internal };
}

/**
 * body-parser (and other http-errors) client errors are plain objects with an
 * exposable 4xx status, for example "entity too large" (413). They are the
 * caller's fault, so they are not INTERNAL_ERROR.
 */
function clientErrorStatus(exception: unknown): number | undefined {
  if (typeof exception !== 'object' || exception === null) {
    return undefined;
  }
  const { status, statusCode, expose, type } = exception as Record<string, unknown>;
  const code = typeof status === 'number' ? status : statusCode;
  if (typeof code !== 'number' || !Number.isInteger(code) || code < CLIENT_ERROR_MIN || code > CLIENT_ERROR_MAX) {
    return undefined;
  }
  const isBodyParserError = typeof type === 'string' && type.startsWith('entity.');
  return expose === true || isBodyParserError ? code : undefined;
}

function classifyHttpStatus(status: number): Classified {
  switch (status) {
    case HTTP_STATUS.BadRequest:
    case HTTP_STATUS.PayloadTooLarge:
    case HTTP_STATUS.UnsupportedMediaType:
    case HTTP_STATUS.UnprocessableEntity:
      return { code: ProblemCode.ValidationFailed, detail: DETAILS.invalidRequest, errors: [] };
    case HTTP_STATUS.Unauthorized:
      return { code: ProblemCode.AuthenticationRequired, detail: DETAILS.authenticationRequired };
    case HTTP_STATUS.Forbidden:
      return { code: ProblemCode.RoleNotAllowed, detail: DETAILS.roleNotAllowed };
    case HTTP_STATUS.NotFound:
    case HTTP_STATUS.MethodNotAllowed:
      return { code: ProblemCode.NotFound, detail: DETAILS.notFound };
    case HTTP_STATUS.TooManyRequests:
      return { code: ProblemCode.TooManySignInAttempts, detail: INPUT_MESSAGES.tooManySignInAttempts };
    case HTTP_STATUS.ServiceUnavailable:
      return { code: ProblemCode.DependencyUnavailable, detail: DETAILS.dependencyUnavailable };
    default:
      return { code: ProblemCode.InternalError, detail: DETAILS.internal };
  }
}
