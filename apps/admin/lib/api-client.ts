import {
  API_V1_BASE_PATH,
  Console,
  type ConsoleHome,
  type FieldError,
  HTTP_STATUS,
  isConsole,
  isRole,
  PROBLEM_CODES,
  ProblemCode,
  type Role,
  type SignInRequest,
  type SignInResponse,
} from '@whitebank-lending-mvp/core/api';
import { z } from 'zod';
import { readSessionToken } from './session-cookie';

/** Local `pnpm dev` runs the API on the host; Compose sets API_INTERNAL_URL to the api service. */
const DEFAULT_API_INTERNAL_URL = 'http://localhost:3000';
const REQUEST_TIMEOUT_MS = 10_000;

const UNAVAILABLE_DETAIL = 'The service is not reachable. Try again shortly.';
const UNEXPECTED_DETAIL = 'The service sent an unexpected response. Try again shortly.';
const SIGN_IN_REQUIRED_DETAIL = 'Sign in to continue.';

/** An error answered by the API (or a failure to reach it), already worded for the user. */
export class ApiProblem extends Error {
  readonly fieldErrors: readonly FieldError[];
  readonly requestId: string | undefined;

  constructor(
    readonly status: number,
    readonly code: ProblemCode,
    readonly detail: string,
    extra: { readonly fieldErrors?: readonly FieldError[]; readonly requestId?: string; readonly cause?: unknown } = {},
  ) {
    super(detail, extra.cause === undefined ? undefined : { cause: extra.cause });
    this.name = 'ApiProblem';
    this.fieldErrors = extra.fieldErrors ?? [];
    this.requestId = extra.requestId;
  }
}

const sessionUserSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  role: z.custom<Role>(isRole),
});

const signInResponseSchema = z.object({
  accessToken: z.string().min(1),
  expiresAt: z.iso.datetime({ offset: true }),
  user: sessionUserSchema,
});

const consoleHomeSchema = z.object({
  user: sessionUserSchema,
  console: z.custom<Console>(isConsole),
  available: z.array(z.object({ key: z.string(), label: z.string(), href: z.string() })),
  upcoming: z.array(z.object({ key: z.string(), label: z.string(), item: z.string() })),
});

const problemSchema = z.object({
  status: z.number(),
  detail: z.string(),
  code: z.custom<ProblemCode>((value) => typeof value === 'string' && (PROBLEM_CODES as readonly string[]).includes(value)),
  requestId: z.string().optional(),
  errors: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
});

interface ApiRequest {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly token?: string;
  readonly body?: unknown;
}

function apiBaseUrl(): string {
  const configured = process.env.API_INTERNAL_URL;
  return (configured && configured.length > 0 ? configured : DEFAULT_API_INTERNAL_URL).replace(/\/+$/, '');
}

async function toProblem(response: Response): Promise<ApiProblem> {
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = problemSchema.safeParse(body);
  if (!parsed.success) {
    return new ApiProblem(response.status, ProblemCode.InternalError, UNEXPECTED_DETAIL);
  }
  const { status, code, detail, requestId, errors } = parsed.data;
  return new ApiProblem(status, code, detail, {
    fieldErrors: errors ?? [],
    ...(requestId !== undefined ? { requestId } : {}),
  });
}

async function send(request: ApiRequest): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (request.token !== undefined) {
    headers.Authorization = `Bearer ${request.token}`;
  }
  if (request.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    return await fetch(`${apiBaseUrl()}${request.path}`, {
      method: request.method,
      headers,
      ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, UNAVAILABLE_DETAIL, { cause });
  }
}

async function call<Schema extends z.ZodType>(request: ApiRequest, schema: Schema): Promise<z.output<Schema>> {
  const response = await send(request);
  if (!response.ok) {
    throw await toProblem(response);
  }
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiProblem(HTTP_STATUS.BadGateway, ProblemCode.InternalError, UNEXPECTED_DETAIL);
  }
  return parsed.data;
}

/** POST /api/v1/auth/sign-in for the admin console. */
export function signIn(credentials: Pick<SignInRequest, 'email' | 'password'>): Promise<SignInResponse> {
  const body: SignInRequest = { ...credentials, console: Console.Admin };
  return call({ method: 'POST', path: `${API_V1_BASE_PATH}/auth/sign-in`, body }, signInResponseSchema);
}

/** GET /api/v1/admin/home with the session cookie's token as the bearer. */
export async function getConsoleHome(): Promise<ConsoleHome> {
  const token = await readSessionToken();
  if (token === undefined) {
    throw new ApiProblem(HTTP_STATUS.Unauthorized, ProblemCode.AuthenticationRequired, SIGN_IN_REQUIRED_DETAIL);
  }
  return call({ method: 'GET', path: `${API_V1_BASE_PATH}/admin/home`, token }, consoleHomeSchema);
}
