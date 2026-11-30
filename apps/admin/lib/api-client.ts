import {
  type AdminCreditPolicyView,
  type AdminUsersView,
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
  type ChangeSimulatedServiceModeRequest,
  SIMULATED_SERVICE_MODE_CHANGE_SOURCES,
  SIMULATED_SERVICE_MODE_NAMES,
  SIMULATED_SERVICE_MODE_SERVICE_NAMES,
  type SimulatedServiceModeChangeView,
  type SimulatedServiceModeName,
  type SimulatedServiceModeServiceName,
  type SimulatedServiceModesView,
  type SimulatedServiceModeView,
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
  /** The raw `Retry-After` header of a 429, for the sign-in action to read. Never set for other statuses. */
  readonly retryAfter: string | undefined;

  constructor(
    readonly status: number,
    readonly code: ProblemCode,
    readonly detail: string,
    extra: {
      readonly fieldErrors?: readonly FieldError[];
      readonly requestId?: string;
      readonly retryAfter?: string;
      readonly cause?: unknown;
    } = {},
  ) {
    super(detail, extra.cause === undefined ? undefined : { cause: extra.cause });
    this.name = 'ApiProblem';
    this.fieldErrors = extra.fieldErrors ?? [];
    this.requestId = extra.requestId;
    this.retryAfter = extra.retryAfter;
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

const modeChangeSchema = z.object({
  id: z.string(),
  service: z.enum(SIMULATED_SERVICE_MODE_SERVICE_NAMES),
  fromMode: z.enum(SIMULATED_SERVICE_MODE_NAMES),
  toMode: z.enum(SIMULATED_SERVICE_MODE_NAMES),
  source: z.enum(SIMULATED_SERVICE_MODE_CHANGE_SOURCES),
  changedAt: z.iso.datetime({ offset: true }),
  changedBy: z.object({ userId: z.string(), displayName: z.string(), role: z.custom<Role>(isRole) }).nullable(),
});

const serviceModeSchema = z.object({
  service: z.enum(SIMULATED_SERVICE_MODE_SERVICE_NAMES),
  name: z.string(),
  simulated: z.literal(true),
  mode: z.enum(SIMULATED_SERVICE_MODE_NAMES),
  startUpMode: z.enum(SIMULATED_SERVICE_MODE_NAMES),
  allowedModes: z.array(z.enum(SIMULATED_SERVICE_MODE_NAMES)),
  lastChange: modeChangeSchema.nullable(),
});

const serviceModesSchema = z.object({ services: z.array(serviceModeSchema) });

// The API answers `{ changes: [...] }` (design D4); the console works with the list itself.
const modeChangesSchema = z.object({ changes: z.array(modeChangeSchema) }).transform((body) => body.changes);

const decimalString = z.string().regex(/^\d+(\.\d+)?$/);

// Strict: a key the contract does not name fails the parse, so a field added to the response by mistake (a hash, a
// tenant id) is refused instead of passing quietly through to a page.
const adminUserSchema = z.strictObject({
  id: z.string(),
  displayName: z.string(),
  email: z.string(),
  role: z.custom<Role>(isRole),
  console: z.custom<Console>(isConsole),
  isActive: z.boolean(),
  authority: z.strictObject({ maxAmount: decimalString, grades: z.array(z.string()) }).nullable(),
});

const adminUsersSchema = z.strictObject({ users: z.array(adminUserSchema) });

const creditPolicySchema = z.strictObject({
  product: z.strictObject({
    code: z.string(),
    name: z.string(),
    version: z.number().int(),
    minAmount: decimalString,
    maxAmount: decimalString,
    autoApprovalLimit: decimalString,
    minTenorMonths: z.number().int(),
    maxTenorMonths: z.number().int(),
    processingFeeRate: decimalString,
    gradeRates: z.array(z.strictObject({ grade: z.string(), monthlyRate: decimalString })),
  }),
  ruleSet: z.strictObject({
    name: z.string(),
    version: z.string(),
    knockouts: z.array(z.strictObject({ description: z.string() })),
    referralTriggers: z.array(z.strictObject({ description: z.string(), threshold: decimalString.nullable() })),
    bands: z.strictObject({ approveFromScore: z.number(), referFromScore: z.number() }),
    gradeMinimumScores: z.array(z.strictObject({ grade: z.string(), minScore: z.number() })),
  }),
  scorecard: z.strictObject({
    name: z.string(),
    version: z.string(),
    basePoints: z.number(),
    factors: z.array(
      z.strictObject({
        label: z.string(),
        points: z.array(
          z.strictObject({
            label: z.string(),
            bound: z.strictObject({ kind: z.enum(['below', 'from']), value: decimalString }).nullable(),
            points: z.number(),
          }),
        ),
      }),
    ),
    recommendedAmount: z.strictObject({ incomeMultiple: decimalString, roundDownTo: decimalString }),
  }),
});

const problemSchema = z.object({
  status: z.number(),
  detail: z.string(),
  code: z.custom<ProblemCode>((value) => typeof value === 'string' && (PROBLEM_CODES as readonly string[]).includes(value)),
  requestId: z.string().optional(),
  errors: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
});

interface ApiRequest {
  readonly method: 'GET' | 'POST' | 'PUT';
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
  const retryAfter = response.status === HTTP_STATUS.TooManyRequests ? response.headers.get('Retry-After') : null;
  return new ApiProblem(status, code, detail, {
    fieldErrors: errors ?? [],
    ...(retryAfter !== null ? { retryAfter } : {}),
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

/** The session cookie's token, or a 401 problem without calling the API when the browser has none. */
async function requireToken(): Promise<string> {
  const token = await readSessionToken();
  if (token === undefined) {
    throw new ApiProblem(HTTP_STATUS.Unauthorized, ProblemCode.AuthenticationRequired, SIGN_IN_REQUIRED_DETAIL);
  }
  return token;
}

/** GET /api/v1/admin/home with the session cookie's token as the bearer. */
export async function getConsoleHome(): Promise<ConsoleHome> {
  const token = await requireToken();
  return call({ method: 'GET', path: `${API_V1_BASE_PATH}/admin/home`, token }, consoleHomeSchema);
}

const SIMULATED_SERVICES_PATH = `${API_V1_BASE_PATH}/admin/simulated-services`;

/** GET /api/v1/admin/simulated-services: each simulated service with its live mode, start-up mode and allowed modes. */
export async function getSimulatedServices(): Promise<SimulatedServiceModesView> {
  const token = await requireToken();
  return call({ method: 'GET', path: SIMULATED_SERVICES_PATH, token }, serviceModesSchema);
}

/** PUT /api/v1/admin/simulated-services/:service/mode: sets one service's mode and answers with its row. */
export async function setSimulatedServiceMode(service: SimulatedServiceModeServiceName, mode: SimulatedServiceModeName): Promise<SimulatedServiceModeView> {
  const token = await requireToken();
  return call(
    { method: 'PUT', path: `${SIMULATED_SERVICES_PATH}/${encodeURIComponent(service)}/mode`, token, body: { mode } satisfies ChangeSimulatedServiceModeRequest },
    serviceModeSchema,
  );
}

/** GET /api/v1/admin/simulated-services/mode-changes: the recorded mode changes, newest first. */
export async function getSimulatedServiceModeChanges(): Promise<readonly SimulatedServiceModeChangeView[]> {
  const token = await requireToken();
  return call({ method: 'GET', path: `${SIMULATED_SERVICES_PATH}/mode-changes`, token }, modeChangesSchema);
}

/** GET /api/v1/admin/users: every staff user of the tenant, read only. Never carries a secret (the schema is strict). */
export async function getUsers(): Promise<AdminUsersView> {
  const token = await requireToken();
  return call({ method: 'GET', path: `${API_V1_BASE_PATH}/admin/users`, token }, adminUsersSchema);
}

/** GET /api/v1/admin/credit-policy: the product, rule set and scorecard a new decision would use. */
export async function getCreditPolicy(): Promise<AdminCreditPolicyView> {
  const token = await requireToken();
  return call({ method: 'GET', path: `${API_V1_BASE_PATH}/admin/credit-policy`, token }, creditPolicySchema);
}
