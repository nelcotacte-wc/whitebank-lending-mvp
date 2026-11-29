import { type ArgumentsHost, BadRequestException, HttpException, Logger, NotFoundException } from '@nestjs/common';
import { Role } from '../api/roles';
import {
  ConcurrentUpdateError,
  DuplicateOpenApplicationError,
  IdempotencyKeyReusedError,
  InvalidStatusTransitionError,
  NotFoundError,
  RoleNotAllowedError,
  TooManyModeChangesError,
  ValidationFailedError,
} from '../errors/domain-error';
import { ProblemDetailsFilter } from './problem-details.filter';

/** Stands in for @nestjs/throttler's ThrottlerException (a 429). */
class ThrottlerLikeException extends HttpException {
  constructor() {
    super('Too Many Requests', 429);
  }
}

interface Captured {
  status?: number;
  headers: Record<string, string>;
  body?: Record<string, unknown>;
}

function hostFor(url: string): { host: ArgumentsHost; captured: Captured } {
  const captured: Captured = { headers: {} };
  const response = {
    status: (code: number) => {
      captured.status = code;
    },
    setHeader: (name: string, value: string) => {
      captured.headers[name.toLowerCase()] = value;
    },
    json: (body: Record<string, unknown>) => {
      captured.body = body;
    },
  };
  const request = { url, originalUrl: url, requestId: '7d7f5b8e-1f1a-4c3e-9b2a-2f9a6c1e0b11' };
  const host = {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ArgumentsHost;
  return { host, captured };
}

describe('ProblemDetailsFilter', () => {
  const filter = new ProblemDetailsFilter();

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('writes a domain error as problem details with every required field', () => {
    const { host, captured } = hostFor('/api/admin/home?x=1');
    filter.catch(new RoleNotAllowedError(Role.LoanOfficer), host);

    expect(captured.status).toBe(403);
    expect(captured.headers['content-type']).toBe('application/problem+json');
    expect(captured.body).toEqual({
      type: '/problems/role-not-allowed',
      title: 'Not allowed for your role',
      status: 403,
      detail: expect.stringContaining('Loan officer'),
      instance: '/api/admin/home',
      code: 'ROLE_NOT_ALLOWED',
      requestId: '7d7f5b8e-1f1a-4c3e-9b2a-2f9a6c1e0b11',
    });
  });

  it('adds errors[] for validation failures', () => {
    const { host, captured } = hostFor('/api/auth/sign-in');
    filter.catch(new ValidationFailedError([{ field: 'email', message: 'Enter an email address.' }]), host);

    expect(captured.status).toBe(422);
    expect(captured.body?.code).toBe('VALIDATION_FAILED');
    expect(captured.body?.errors).toEqual([{ field: 'email', message: 'Enter an email address.' }]);
  });

  it('turns a 400 (such as a malformed JSON body) into 422 VALIDATION_FAILED', () => {
    const { host, captured } = hostFor('/api/auth/sign-in');
    filter.catch(new BadRequestException('Unexpected token'), host);

    expect(captured.status).toBe(422);
    expect(captured.body?.code).toBe('VALIDATION_FAILED');
    expect(captured.body?.detail).toBe('The request could not be read. Send a valid JSON body with the expected fields.');
  });

  it('maps an unknown route to 404 NOT_FOUND', () => {
    const { host, captured } = hostFor('/api/does-not-exist');
    filter.catch(new NotFoundException('Cannot GET /api/does-not-exist'), host);

    expect(captured.status).toBe(404);
    expect(captured.body?.code).toBe('NOT_FOUND');
  });

  it('maps a NotFoundError to 404 NOT_FOUND with its own detail', () => {
    const { host, captured } = hostFor('/api/applications/0b6f3c5e-5f61-4c0b-8a43-1d1a2b3c4d5e');
    filter.catch(new NotFoundError(), host);

    expect(captured.status).toBe(404);
    expect(captured.body?.code).toBe('NOT_FOUND');
    expect(captured.body?.detail).toBe('No case with this id. Check the link or open it from the case list.');
  });

  it('maps a 429 to TOO_MANY_SIGN_IN_ATTEMPTS', () => {
    const { host, captured } = hostFor('/api/auth/sign-in');
    filter.catch(new ThrottlerLikeException(), host);

    expect(captured.status).toBe(429);
    expect(captured.body?.code).toBe('TOO_MANY_SIGN_IN_ATTEMPTS');
  });

  it('writes a mode-change limit error as TOO_MANY_MODE_CHANGES, not as a sign-in limit', () => {
    const { host, captured } = hostFor('/api/v1/admin/simulated-services/credit_bureau/mode');
    filter.catch(new TooManyModeChangesError(30), host);

    expect(captured.status).toBe(429);
    expect(captured.body?.code).toBe('TOO_MANY_MODE_CHANGES');
    expect(captured.body?.type).toBe('/problems/too-many-mode-changes');
    expect(captured.body?.detail).toBe('Too many mode changes. Wait 30 seconds before trying again.');
  });

  it('hides everything about an unexpected error and logs only name, message and stack', () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const failure = Object.assign(new Error('relation "x" does not exist'), {
      name: 'QueryFailedError',
      parameters: ['paolo.tan@whitebank.test'],
    });
    const { host, captured } = hostFor('/api/backoffice/home');
    filter.catch(failure, host);

    expect(captured.status).toBe(500);
    expect(captured.body?.code).toBe('INTERNAL_ERROR');
    const serialised = JSON.stringify(captured.body);
    expect(serialised).not.toContain('relation');
    expect(serialised).not.toContain('at ');
    expect(serialised).not.toContain('paolo');
    const loggedText = JSON.stringify(logged.mock.calls);
    expect(loggedText).toContain('QueryFailedError');
    expect(loggedText).toContain('7d7f5b8e-1f1a-4c3e-9b2a-2f9a6c1e0b11');
    expect(loggedText).not.toContain('paolo.tan@whitebank.test');
  });
});

describe('ProblemDetailsFilter: http-errors from body-parser', () => {
  const filter = new ProblemDetailsFilter();
  const httpError = (status: number, extra: Record<string, unknown>): Error =>
    Object.assign(new Error('request entity too large'), { status, statusCode: status, ...extra });

  afterEach(() => jest.restoreAllMocks());

  it('maps "entity too large" (413) to 422 VALIDATION_FAILED without logging an unhandled error', () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { host, captured } = hostFor('/api/auth/sign-in');

    filter.catch(httpError(413, { expose: true, type: 'entity.too.large' }), host);

    expect(captured.status).toBe(422);
    expect(captured.body).toMatchObject({ code: 'VALIDATION_FAILED', status: 422 });
    expect(logged).not.toHaveBeenCalled();
  });

  it('maps an exposable 4xx http-error through the same status table', () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { host, captured } = hostFor('/api/auth/sign-in');

    filter.catch(httpError(415, { expose: true }), host);

    expect(captured.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it.each([
    ['a 4xx without expose or an entity type', httpError(400, {})],
    ['a 5xx http-error', httpError(500, { expose: false })],
    ['an error whose status is not a number', httpError(400, { status: '400', statusCode: undefined, expose: true })],
  ])('still treats %s as INTERNAL_ERROR', (_name, error) => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { host, captured } = hostFor('/api/x');

    filter.catch(error, host);

    expect(captured.status).toBe(500);
    expect(captured.body).toMatchObject({ code: 'INTERNAL_ERROR' });
  });
});

describe('ProblemDetailsFilter: too many sign-in attempts', () => {
  it('uses one neutral detail, since the account or the address limit can trigger it', () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { host, captured } = hostFor('/api/auth/sign-in');

    new ProblemDetailsFilter().catch(new ThrottlerLikeException(), host);

    expect(captured.status).toBe(429);
    expect(captured.body).toMatchObject({
      code: 'TOO_MANY_SIGN_IN_ATTEMPTS',
      detail: 'Too many sign-in attempts. Wait before trying again.',
    });
    jest.restoreAllMocks();
  });
});

describe('ProblemDetailsFilter: 409 conflicts', () => {
  const filter = new ProblemDetailsFilter();

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('writes a duplicate open application as 409 with the open case id and no log line', () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { host, captured } = hostFor('/api/applications');

    filter.catch(
      new DuplicateOpenApplicationError('Joel Reyes', 'Personal loan', 'APP-1002', '0b6f3c5e-5f61-4c0b-8a43-1d1a2b3c4d5e'),
      host,
    );

    expect(captured.status).toBe(409);
    expect(captured.body).toEqual({
      type: '/problems/duplicate-open-application',
      title: 'The applicant already has an open application',
      status: 409,
      detail: 'Joel Reyes already has an open Personal loan application (APP-1002).',
      instance: '/api/applications',
      code: 'DUPLICATE_OPEN_APPLICATION',
      requestId: '7d7f5b8e-1f1a-4c3e-9b2a-2f9a6c1e0b11',
      openApplicationId: '0b6f3c5e-5f61-4c0b-8a43-1d1a2b3c4d5e',
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    [new IdempotencyKeyReusedError(), 'IDEMPOTENCY_KEY_REUSED'],
    [new InvalidStatusTransitionError('AUTO_APPROVED', 'BOOKED'), 'INVALID_STATUS_TRANSITION'],
    [new ConcurrentUpdateError(), 'CONCURRENT_UPDATE'],
  ])('writes %p as 409 without the openApplicationId extension', (error, code) => {
    const { host, captured } = hostFor('/api/applications');

    filter.catch(error, host);

    expect(captured.status).toBe(409);
    expect(captured.body).toMatchObject({ code, status: 409 });
    expect(captured.body).not.toHaveProperty('openApplicationId');
  });

  it('words an invalid move with the status labels and an unknown start as a new case', () => {
    expect(new InvalidStatusTransitionError('AUTO_APPROVED', 'BOOKED').detail).toContain('"Auto-approved" cannot move to "Booked"');
    expect(new InvalidStatusTransitionError(null, 'DRAFT').detail).toContain('A new case cannot move to "Draft"');
  });

  it('tells the user to reload after a concurrent update', () => {
    expect(new ConcurrentUpdateError().detail).toContain('Reload the case');
  });
});
