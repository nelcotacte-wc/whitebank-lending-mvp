import {
  API_V1_BASE_PATH,
  type AcceptOfferRequest,
  type ApplicationDetail,
  type ApplicationFormOptions,
  ApplicationListView,
  type ApproverDecisionRequest,
  type BookingActionRequest,
  type BookingActionResult,
  BOOKING_PAYOUT_COMPLETED_BY_ANOTHER,
  BookingAttemptKind,
  BookingAttemptOutcome,
  BookingAttemptRequestKind,
  BookingExceptionKind,
  type BookingExceptionRow,
  type BookingView,
  type ApplicationStatus,
  type ApplicationSummary,
  CONSENT_TYPES,
  ConsentChannel,
  Console,
  type ConsoleHome,
  type DecisionGrade,
  DecisionOutcome,
  DecisionRecordKind,
  type DisbursementView,
  type FieldError,
  HTTP_STATUS,
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENT_REPLAYED_HEADER,
  isApplicationStatus,
  isConsole,
  isMismatchField,
  isRole,
  type LoanAccountUnavailableCause,
  type LoanAccountView,
  type MismatchField,
  type OfferView,
  PROBLEM_CODES,
  ProblemCode,
  REASON_CODES,
  type RecheckRequest,
  type RecommendRequest,
  type RecordsAgreeView,
  type ReplayResult,
  type Role,
  REVIEW_REASON_CODES,
  RULE_IDS,
  type ServiceUnavailableCause,
  type SignInRequest,
  type SignInResponse,
  type SubmitApplicationRequest,
  type SubmitBookingRequest,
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
  /** Only on a DUPLICATE_OPEN_APPLICATION problem: the open case to link to. */
  readonly openApplicationId: string | undefined;

  constructor(
    readonly status: number,
    readonly code: ProblemCode,
    readonly detail: string,
    extra: {
      readonly fieldErrors?: readonly FieldError[];
      readonly requestId?: string;
      readonly openApplicationId?: string;
      readonly retryAfter?: string;
      readonly cause?: unknown;
    } = {},
  ) {
    super(detail, extra.cause === undefined ? undefined : { cause: extra.cause });
    this.name = 'ApiProblem';
    this.fieldErrors = extra.fieldErrors ?? [];
    this.requestId = extra.requestId;
    this.openApplicationId = extra.openApplicationId;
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

/** A string that is one of a closed set from core, narrowed to the set's union type. */
function oneOf<Value extends string>(allowed: readonly Value[]): z.ZodType<Value> {
  return z.custom<Value>((value) => typeof value === 'string' && allowed.some((candidate) => candidate === value));
}

const problemSchema = z.object({
  status: z.number(),
  detail: z.string(),
  code: oneOf(PROBLEM_CODES),
  requestId: z.string().optional(),
  errors: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
  openApplicationId: z.uuid().optional(),
});

// ---------------------------------------------------------------------------
// Application response schemas. Each mirrors packages/core/src/api/applications.ts.
// Money and ratios stay decimal strings; nothing here turns them into numbers.
// ---------------------------------------------------------------------------

const uuid = z.uuid();
const decimalString = z.string().regex(/^-?\d+(\.\d+)?$/);
const instant = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();

const applicationStatusSchema = z.custom<ApplicationStatus>(isApplicationStatus);
const reasonCodeSchema = oneOf(REASON_CODES);
const ruleIdSchema = oneOf(RULE_IDS);
const consentTypeSchema = oneOf(CONSENT_TYPES);
const consentChannelSchema = oneOf(Object.values(ConsentChannel));
const decisionOutcomeSchema = oneOf(Object.values(DecisionOutcome));
const decisionGradeSchema = z.enum(['A', 'B', 'C', 'D', 'E'] satisfies DecisionGrade[]);
const reviewReasonCodeSchema = oneOf(REVIEW_REASON_CODES);
const unavailableCauseSchema = oneOf<ServiceUnavailableCause>(['outage', 'timeout']);
// The loan account read adds `not_found`: the core answered that it holds no record of the booked account.
const loanAccountCauseSchema = oneOf<LoanAccountUnavailableCause>(['outage', 'timeout', 'not_found']);

const applicationFormOptionsSchema = z.object({
  applicants: z.array(z.object({ id: uuid, displayName: z.string(), customerReference: z.string() })),
  product: z.object({
    code: z.string(),
    name: z.string(),
    version: z.number().int(),
    label: z.string(),
    minAmount: decimalString,
    maxAmount: decimalString,
    minTenorMonths: z.number().int(),
    maxTenorMonths: z.number().int(),
  }),
});

const versionsSchema = z.object({
  product: z.string(),
  ruleSet: z.string(),
  scorecard: z.string(),
  engine: z.string(),
});

const serviceKeySchema = z.enum(['credit_bureau', 'kyc_aml']);

const serviceResultSchema = z.object({
  service: serviceKeySchema,
  serviceName: z.string(),
  simulated: z.literal(true),
  provider: z.string(),
  availability: z.enum(['available', 'unavailable']),
  cause: unavailableCauseSchema.nullable(),
  reference: z.string().nullable(),
  details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  at: instant,
});

const decisionSchema = z.object({
  outcome: decisionOutcomeSchema,
  score: z.number().nullable(),
  grade: decisionGradeSchema.nullable(),
  reasons: z.array(z.object({ code: reasonCodeSchema, text: z.string() })),
  recommendedTerms: z
    .object({ amount: decimalString.nullable(), tenorMonths: z.number().int(), note: z.string().nullable() })
    .nullable(),
  inputs: z.object({
    amount: decimalString,
    tenorMonths: z.number().int(),
    declaredMonthlyIncome: decimalString,
    verifiedMonthlyIncome: decimalString,
    employmentType: z.enum(['employed', 'self_employed']),
    ageYears: z.number().int(),
    decisionDate: isoDate,
  }),
  services: z.array(serviceResultSchema),
  derived: z.object({ debtToIncome: decimalString.nullable(), incomeVariance: decimalString }),
  rules: z.array(
    z.object({
      id: ruleIdSchema,
      kind: z.enum(['knockout', 'trigger', 'band']),
      result: z.enum(['pass', 'fail', 'warn', 'not_evaluated']),
      value: z.string().nullable(),
      threshold: z.string().nullable(),
    }),
  ),
  scoreBreakdown: z
    .object({
      lines: z.array(
        z.object({ key: z.string(), label: z.string(), detail: z.string().nullable(), points: z.number() }),
      ),
      total: z.number(),
    })
    .nullable(),
  versions: versionsSchema,
  recordedAt: instant,
});

const reviewActorSchema = z.object({ displayName: z.string(), roleLabel: z.string() });

/** What tells one decision record from another; mirrors DecisionRecordMetaView in core's api/recheck.ts. */
const decisionRecordMetaShape = {
  id: uuid,
  kind: oneOf(Object.values(DecisionRecordKind)),
  sequence: z.number().int(),
  supersedesId: uuid.nullable(),
  recheckedService: serviceKeySchema.nullable(),
  requestedBy: reviewActorSchema.nullable(),
};

const currentDecisionSchema = decisionSchema.extend(decisionRecordMetaShape);

const decisionRecordSummarySchema = z.object({
  ...decisionRecordMetaShape,
  outcome: decisionOutcomeSchema,
  score: z.number().nullable(),
  grade: decisionGradeSchema.nullable(),
  reasons: z.array(z.object({ code: reasonCodeSchema, text: z.string() })),
  services: z.array(serviceResultSchema),
  recordedAt: instant,
});

const changeValues = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));

const caseEventSchema = z.object({
  sequence: z.number().int(),
  occurredAt: instant,
  actor: z.object({ kind: z.enum(['staff', 'system']), displayName: z.string(), roleLabel: z.string() }),
  fromStatus: applicationStatusSchema.nullable(),
  toStatus: applicationStatusSchema,
  reason: z.string(),
  changes: z.object({ before: changeValues, after: changeValues }),
});

const recommendationSchema = z.object({
  id: uuid,
  sequence: z.number().int(),
  decision: z.enum(['approve', 'counter_offer', 'decline']),
  amount: decimalString.nullable(),
  tenorMonths: z.number().int().nullable(),
  matchesAutomated: z.boolean(),
  reasonCode: reviewReasonCodeSchema.nullable(),
  reasonText: z.string().nullable(),
  note: z.string().nullable(),
  recommender: reviewActorSchema,
  createdAt: instant,
});

const approverDecisionSchema = z.object({
  id: uuid,
  recommendationId: uuid,
  decision: z.enum(['approve', 'decline', 'return']),
  amount: decimalString.nullable(),
  tenorMonths: z.number().int().nullable(),
  grade: decisionGradeSchema.nullable(),
  authority: z.object({ maxAmount: decimalString, grades: z.array(decisionGradeSchema) }).nullable(),
  reasonCode: reviewReasonCodeSchema.nullable(),
  reasonText: z.string().nullable(),
  note: z.string().nullable(),
  approver: reviewActorSchema,
  createdAt: instant,
});

const viewerAuthoritySchema = z.object({
  maxAmount: decimalString.nullable(),
  grades: z.array(decisionGradeSchema),
  covers: z.boolean(),
  reason: z.string().nullable(),
});

const offerScheduleLineSchema = z.object({
  instalmentNumber: z.number().int(),
  dueDate: isoDate,
  instalment: decimalString,
  principalPart: decimalString,
  interestPart: decimalString,
});

const offerSchema = z.object({
  id: uuid,
  basis: z.enum(['recommended_terms', 'approved_terms']),
  amount: decimalString,
  tenorMonths: z.number().int(),
  grade: decisionGradeSchema,
  monthlyAddOnRatePercent: decimalString,
  processingFeeRatePercent: decimalString,
  interest: decimalString,
  totalOfPayments: decimalString,
  processingFee: decimalString,
  netProceeds: decimalString,
  regularInstalment: decimalString,
  finalInstalment: decimalString,
  instalmentCount: z.number().int(),
  valueDate: isoDate,
  maturityDate: isoDate,
  schedule: z.array(offerScheduleLineSchema),
  quoteProvider: z.string(),
  quoteReference: z.string(),
  simulated: z.literal(true),
  preparedBy: reviewActorSchema,
  preparedAt: instant,
  differenceFromRequest: z
    .object({
      requestedAmount: decimalString,
      requestedTenorMonths: z.number().int(),
      amountDiffers: z.boolean(),
      tenorDiffers: z.boolean(),
      text: z.string(),
    })
    .nullable(),
});

const acceptanceSchema = z.object({
  id: uuid,
  offerId: uuid,
  acceptedByName: z.string(),
  recordedBy: reviewActorSchema,
  signatureReference: z.string(),
  signatureProvider: z.string(),
  simulated: z.literal(true),
  signedAt: instant,
});

const caseActionsSchema = z.object({
  recommend: z.boolean(),
  decide: z.boolean(),
  prepareOffer: z.boolean(),
  acceptOffer: z.boolean(),
  submitBooking: z.boolean(),
  checkBooking: z.boolean(),
  retryBooking: z.boolean(),
  retryDisbursement: z.boolean(),
  recheck: z.array(serviceKeySchema),
});

// ---------------------------------------------------------------------------
// Booking, loan account, disbursement and records-agree schemas. Each mirrors packages/core/src/api/booking.ts.
// Every amount and rate is a decimal string; nothing here turns one into a number.
// ---------------------------------------------------------------------------

/** A differing field as the API stores it: a known figure, or `schedule.<instalment number>.<part>` (core decides which). */
const mismatchFieldSchema = z.custom<MismatchField>(isMismatchField);

const attemptOutcomeSchema = oneOf(Object.values(BookingAttemptOutcome));

const bookingAttemptSchema = z
  .object({
    sequence: z.number().int().positive(),
    kind: oneOf(Object.values(BookingAttemptKind)),
    requestKind: oneOf(Object.values(BookingAttemptRequestKind)),
    outcome: attemptOutcomeSchema,
    unavailableCause: unavailableCauseSchema.nullable(),
    rejectionCode: z.string().nullable(),
    mismatchFields: z.array(mismatchFieldSchema),
    accountNumber: z.string().nullable(),
    netAmount: decimalString.nullable(),
    processingFee: decimalString.nullable(),
    disbursementReference: z.string().nullable(),
    disbursedAmount: decimalString.nullable(),
    resultingStatus: applicationStatusSchema,
    resultingVersion: z.number().int(),
    triggeredBy: reviewActorSchema,
    createdAt: instant,
  })
  // An unavailable attempt names why (outage or timeout); the console never guesses a cause for the words it shows.
  .refine((attempt) => attempt.outcome !== BookingAttemptOutcome.Unavailable || attempt.unavailableCause !== null, {
    path: ['unavailableCause'],
    message: 'An unavailable attempt needs a cause.',
  });

const bookingSchema: z.ZodType<BookingView> = z.object({
  id: uuid,
  maker: reviewActorSchema,
  checker: reviewActorSchema.nullable(),
  destinationAccount: z.string(),
  createdAt: instant,
  checkedAt: instant.nullable(),
  attempts: z.array(bookingAttemptSchema),
  viewerIsMaker: z.boolean(),
  netProceeds: decimalString,
  processingFee: decimalString,
});

const loanAccountSchema: z.ZodType<LoanAccountView> = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    account: z.object({
      accountNumber: z.string(),
      principal: decimalString,
      tenorMonths: z.number().int(),
      monthlyAddOnRatePercent: decimalString,
      processingFeeRatePercent: decimalString,
      interest: decimalString,
      totalOfPayments: decimalString,
      processingFee: decimalString,
      valueDate: isoDate,
      maturityDate: isoDate,
      schedule: z.array(offerScheduleLineSchema),
      provider: z.string(),
      simulated: z.literal(true),
    }),
  }),
  z.object({ status: z.literal('unavailable'), cause: loanAccountCauseSchema, accountNumber: z.string() }),
]);

const disbursementSchema: z.ZodType<DisbursementView> = z.object({
  reference: z.string(),
  accountNumber: z.string(),
  netAmount: decimalString,
  processingFeeDeducted: decimalString,
  destinationAccount: z.string(),
  disbursedAt: instant,
  provider: z.string(),
  simulated: z.literal(true),
});

const recordsComparisonSchema = z.object({
  agrees: z.boolean(),
  differingFields: z.array(mismatchFieldSchema),
  text: z.string(),
});

const recordsAgreeSchema: z.ZodType<RecordsAgreeView> = z.object({
  decisionAndOffer: recordsComparisonSchema,
  offerAndLoanAccount: recordsComparisonSchema.nullable(),
  payoutAndLoanAccount: recordsComparisonSchema.nullable(),
});

const applicationDetailSchema = z.object({
  id: uuid,
  reference: z.string(),
  status: applicationStatusSchema,
  version: z.number().int(),
  applicant: z.object({
    id: uuid,
    displayName: z.string(),
    customerReference: z.string(),
    ageYears: z.number().int(),
  }),
  productLabel: z.string(),
  amount: decimalString,
  tenorMonths: z.number().int(),
  declaredMonthlyIncome: decimalString,
  verifiedMonthlyIncome: decimalString,
  consents: z.array(
    z.object({
      type: consentTypeSchema,
      textVersion: z.string(),
      channel: consentChannelSchema,
      givenAt: instant,
      recordedBy: z.string(),
    }),
  ),
  decision: decisionSchema,
  currentDecision: currentDecisionSchema,
  decisionRecords: z.array(decisionRecordSummarySchema),
  history: z.array(caseEventSchema),
  createdAt: instant,
  recommendations: z.array(recommendationSchema),
  approverDecisions: z.array(approverDecisionSchema),
  /** Null until the loan officer prepares the offer. */
  offer: offerSchema.nullable(),
  /** Null until the borrower's acceptance is recorded. */
  acceptance: acceptanceSchema.nullable(),
  viewerAuthority: viewerAuthoritySchema.nullable(),
  actions: caseActionsSchema,
  /** The rates of the case's grade, stored decimal strings such as "1.6000"; null without a grade. */
  pricing: z
    .object({ monthlyAddOnRatePercent: decimalString, processingFeeRatePercent: decimalString })
    .nullable(),
  booking: bookingSchema.nullable(),
  loanAccount: loanAccountSchema.nullable(),
  disbursement: disbursementSchema.nullable(),
  recordsAgree: recordsAgreeSchema.nullable(),
});

const caseResponseSchema = z.object({ case: applicationDetailSchema });

const applicationSummarySchema = z.object({
  id: uuid,
  reference: z.string(),
  applicantName: z.string(),
  customerReference: z.string(),
  amount: decimalString,
  tenorMonths: z.number().int(),
  status: applicationStatusSchema,
  grade: decisionGradeSchema.nullable(),
  firstReason: z.string().nullable(),
  createdAt: instant,
});

const bookingExceptionRowSchema: z.ZodType<BookingExceptionRow> = applicationSummarySchema.extend({
  bookingException: z.object({
    kind: oneOf(Object.values(BookingExceptionKind)),
    label: z.string(),
    cause: z
      .object({
        outcome: attemptOutcomeSchema,
        unavailableCause: unavailableCauseSchema.nullable(),
        rejectionCode: z.string().nullable(),
        mismatchFields: z.array(z.string()),
        text: z.string(),
      })
      .nullable(),
  }),
});

const replaySnapshotSchema = z.object({
  outcome: decisionOutcomeSchema,
  score: z.number().nullable(),
  grade: decisionGradeSchema.nullable(),
  reasonCodes: z.array(reasonCodeSchema),
  recommendedAmount: decimalString.nullable(),
  recommendedTenorMonths: z.number().int().nullable(),
});

const replayResultSchema = z.object({
  matches: z.boolean(),
  engineVersion: z.string(),
  versions: versionsSchema,
  stored: replaySnapshotSchema,
  replayed: replaySnapshotSchema.nullable(),
  cannotReplayReason: z.string().nullable(),
  differences: z.array(
    z.object({
      field: z.enum(['outcome', 'score', 'grade', 'reasonCodes', 'recommendedAmount', 'recommendedTenorMonths']),
      stored: z.string(),
      replayed: z.string(),
    }),
  ),
});

interface ApiRequest {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly token?: string;
  readonly body?: unknown;
  readonly idempotencyKey?: string;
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
  const { status, code, detail, requestId, errors, openApplicationId } = parsed.data;
  const retryAfter = response.status === HTTP_STATUS.TooManyRequests ? response.headers.get('Retry-After') : null;
  return new ApiProblem(status, code, detail, {
    fieldErrors: errors ?? [],
    ...(retryAfter !== null ? { retryAfter } : {}),
    ...(requestId !== undefined ? { requestId } : {}),
    ...(openApplicationId !== undefined ? { openApplicationId } : {}),
  });
}

async function send(request: ApiRequest): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (request.token !== undefined) {
    headers.Authorization = `Bearer ${request.token}`;
  }
  if (request.idempotencyKey !== undefined) {
    headers[IDEMPOTENCY_KEY_HEADER] = request.idempotencyKey;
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

async function callWithResponse<Schema extends z.ZodType>(
  request: ApiRequest,
  schema: Schema,
): Promise<{ readonly data: z.output<Schema>; readonly response: Response }> {
  const response = await send(request);
  if (!response.ok) {
    throw await toProblem(response);
  }
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiProblem(HTTP_STATUS.BadGateway, ProblemCode.InternalError, UNEXPECTED_DETAIL);
  }
  return { data: parsed.data, response };
}

async function call<Schema extends z.ZodType>(request: ApiRequest, schema: Schema): Promise<z.output<Schema>> {
  return (await callWithResponse(request, schema)).data;
}

/** The session cookie's token, or the same 401 the landing call raises when there is none. */
async function requireToken(): Promise<string> {
  const token = await readSessionToken();
  if (token === undefined) {
    throw new ApiProblem(HTTP_STATUS.Unauthorized, ProblemCode.AuthenticationRequired, SIGN_IN_REQUIRED_DETAIL);
  }
  return token;
}

/** POST /api/v1/auth/sign-in for the staff console. */
export function signIn(credentials: Pick<SignInRequest, 'email' | 'password'>): Promise<SignInResponse> {
  const body: SignInRequest = { ...credentials, console: Console.Backoffice };
  return call({ method: 'POST', path: `${API_V1_BASE_PATH}/auth/sign-in`, body }, signInResponseSchema);
}

/** GET /api/v1/backoffice/home with the session cookie's token as the bearer. */
export async function getConsoleHome(): Promise<ConsoleHome> {
  const token = await requireToken();
  return call({ method: 'GET', path: `${API_V1_BASE_PATH}/backoffice/home`, token }, consoleHomeSchema);
}

/** The result of POST /api/v1/applications: the case, and whether the API answered a replay of the same key. */
export interface SubmitApplicationResult {
  readonly detail: ApplicationDetail;
  /** True on a 200 replay (Idempotent-Replayed: true); false on a new 201. */
  readonly replayed: boolean;
}

/** GET /api/v1/applications/form-options (loan officer). */
export async function getApplicationFormOptions(): Promise<ApplicationFormOptions> {
  const token = await requireToken();
  return call({ method: 'GET', path: `${API_V1_BASE_PATH}/applications/form-options`, token }, applicationFormOptionsSchema);
}

/**
 * POST /api/v1/applications (loan officer). The same key always gets the same case, so a retry
 * after a network error is safe. A 409 duplicate carries `openApplicationId` on the ApiProblem.
 */
export async function submitApplication(
  body: SubmitApplicationRequest,
  idempotencyKey: string,
): Promise<SubmitApplicationResult> {
  const token = await requireToken();
  const { data, response } = await callWithResponse(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications`, token, body, idempotencyKey },
    applicationDetailSchema,
  );
  const replayed = response.status === HTTP_STATUS.Ok || response.headers.get(IDEMPOTENT_REPLAYED_HEADER) === 'true';
  return { detail: data, replayed };
}

/** GET /api/v1/applications: the cases the signed-in role may see, newest first. */
export async function listApplications(): Promise<readonly ApplicationSummary[]> {
  const token = await requireToken();
  return call({ method: 'GET', path: `${API_V1_BASE_PATH}/applications`, token }, z.array(applicationSummarySchema));
}

/**
 * GET /api/v1/applications?view=booking-exceptions: the failed bookings and the booked cases with no payout, within
 * the signed-in role's view, each with the wording of its case page. A role with none of them gets an empty list.
 */
export async function listBookingExceptions(): Promise<readonly BookingExceptionRow[]> {
  const token = await requireToken();
  return call(
    { method: 'GET', path: `${API_V1_BASE_PATH}/applications?view=${ApplicationListView.BookingExceptions}`, token },
    z.array(bookingExceptionRowSchema),
  );
}

/** One page of a case list: the rows, and the cursor of the next (older) page when the API named one. */
export interface CasePage<Row> {
  readonly items: readonly Row[];
  /** The case id to pass as `cursor` for the next page, or null on the last page. Only a uuid is ever returned. */
  readonly next: string | null;
}

export interface ListPageRequest {
  readonly cursor?: string | undefined;
  readonly limit: number;
}

const NEXT_LINK_PATTERN = /<([^<>]*)>\s*;[^,]*\brel\s*=\s*"?next"?/i;
const NEXT_LINK_BASE = 'http://link.invalid';

/**
 * The `cursor` value of the `rel="next"` entry of a Link header, or null when there is none, it cannot be read or the
 * cursor is not a uuid. Only that one value is taken: the console builds its own link and never follows the API's.
 */
function nextCursorFrom(link: string | null): string | null {
  const target = link === null ? undefined : NEXT_LINK_PATTERN.exec(link)?.[1];
  if (target === undefined) {
    return null;
  }
  try {
    const cursor = new URL(target, NEXT_LINK_BASE).searchParams.get('cursor');
    return cursor !== null && uuid.safeParse(cursor).success ? cursor : null;
  } catch {
    return null;
  }
}

/**
 * GET /api/v1/applications with `limit`, and optionally `cursor` and `view`: one page, newest first, and the cursor
 * of the next page read from the `Link: <...>; rel="next"` header.
 */
export async function listApplicationsPage(
  request: ListPageRequest & { readonly view: typeof ApplicationListView.BookingExceptions },
): Promise<CasePage<BookingExceptionRow>>;
export async function listApplicationsPage(request: ListPageRequest & { readonly view?: undefined }): Promise<CasePage<ApplicationSummary>>;
export async function listApplicationsPage(
  request: ListPageRequest & { readonly view?: typeof ApplicationListView.BookingExceptions | undefined },
): Promise<CasePage<ApplicationSummary | BookingExceptionRow>> {
  const token = await requireToken();
  const params = new URLSearchParams({ limit: String(request.limit) });
  if (request.cursor !== undefined) {
    params.set('cursor', request.cursor);
  }
  if (request.view !== undefined) {
    params.set('view', request.view);
  }
  const path = `${API_V1_BASE_PATH}/applications?${params.toString()}`;
  const { data, response } =
    request.view === undefined
      ? await callWithResponse({ method: 'GET', path, token }, z.array(applicationSummarySchema))
      : await callWithResponse({ method: 'GET', path, token }, z.array(bookingExceptionRowSchema));
  return { items: data, next: nextCursorFrom(response.headers.get('Link')) };
}

/** GET /api/v1/applications/:id. A case outside the role's view is a 403 ApiProblem. */
export async function getApplication(id: string): Promise<ApplicationDetail> {
  const token = await requireToken();
  return call({ method: 'GET', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}`, token }, applicationDetailSchema);
}

/** GET /api/v1/applications/:id/decision-record/replay: re-runs the stored inputs and compares. */
export async function getDecisionReplay(id: string): Promise<ReplayResult> {
  const token = await requireToken();
  return call(
    { method: 'GET', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/decision-record/replay`, token },
    replayResultSchema,
  );
}

/**
 * POST /api/v1/applications/:id/recommendation (loan officer, REFERRED case). The same key always gives the
 * same result, so a retry after a network error is safe. Answers the case as it is now.
 */
export async function recommendApplication(
  id: string,
  body: RecommendRequest,
  idempotencyKey: string,
): Promise<ApplicationDetail> {
  const token = await requireToken();
  const response = await call(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/recommendation`, token, body, idempotencyKey },
    caseResponseSchema,
  );
  return response.case;
}

/**
 * POST /api/v1/applications/:id/recheck (loan officer, REFERRED case). Calls one simulated service again and stores
 * the result as a new decision record. The same key always gives the same result, so a retry after a network error is
 * safe. Answers the case as it is now. A service that is still down is a 503 DEPENDENCY_UNAVAILABLE ApiProblem with the
 * API's detail, and a case that cannot be re-checked is a 409 RECHECK_NOT_AVAILABLE.
 */
export async function recheckApplication(
  id: string,
  body: RecheckRequest,
  idempotencyKey: string,
): Promise<ApplicationDetail> {
  const token = await requireToken();
  const response = await call(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/recheck`, token, body, idempotencyKey },
    caseResponseSchema,
  );
  return response.case;
}

/** POST /api/v1/applications/:id/approval-decision (approver, RECOMMENDED case). Answers the case as it is now. */
export async function decideApplication(
  id: string,
  body: ApproverDecisionRequest,
  idempotencyKey: string,
): Promise<ApplicationDetail> {
  const token = await requireToken();
  const response = await call(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/approval-decision`, token, body, idempotencyKey },
    caseResponseSchema,
  );
  return response.case;
}

/** The result of POST /api/v1/applications/:id/offer: the offer, and whether it was already prepared. */
export interface PrepareOfferResult {
  readonly offer: OfferView;
  /** True on a 200 (the stored offer, nothing asked of the core); false on a new 201. */
  readonly existing: boolean;
}

/**
 * POST /api/v1/applications/:id/offer (loan officer, approved or auto-approved case, no body). Asks the simulated
 * core banking service for the quote. A core outage is a 503 DEPENDENCY_UNAVAILABLE ApiProblem with the API's detail.
 */
export async function prepareOffer(id: string): Promise<PrepareOfferResult> {
  const token = await requireToken();
  const { data, response } = await callWithResponse(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/offer`, token },
    offerSchema,
  );
  return { offer: data, existing: response.status === HTTP_STATUS.Ok };
}

/**
 * POST /api/v1/applications/:id/offer-acceptance (loan officer). Records that the borrower accepted the prepared
 * offer, signed with the simulated e-signature. The same key always gives the same result, so a retry after a
 * network error is safe. Answers the case as it is now.
 */
export async function acceptOffer(
  id: string,
  body: AcceptOfferRequest,
  idempotencyKey: string,
): Promise<ApplicationDetail> {
  const token = await requireToken();
  const response = await call(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/offer-acceptance`, token, body, idempotencyKey },
    caseResponseSchema,
  );
  return response.case;
}

// ---------------------------------------------------------------------------
// Booking actions (AIM-7): submit, check, booking retry and payout retry. Each answers 200 with a
// BookingActionResult; the page re-reads the case for everything else. The same key always gives the same result.
// ---------------------------------------------------------------------------

/** A submit's outcome is the booking; a check's or a retry's is the attempts it made. */
const bookingActionResultSchema = z
  .object({
    applicationId: uuid,
    status: applicationStatusSchema,
    version: z.number().int(),
    outcome: z.union([bookingSchema, z.array(bookingAttemptSchema)]),
    payout: z.literal(BOOKING_PAYOUT_COMPLETED_BY_ANOTHER).optional(),
  })
  // An absent `payout` stays absent (the type forbids an explicit undefined).
  .transform(({ payout, ...rest }): BookingActionResult => (payout === undefined ? rest : { ...rest, payout }));

/** POST /api/v1/applications/:id/booking (loan operations, OFFER_ACCEPTED case). Answers BOOKING_PENDING_CHECK. */
export async function submitBooking(
  id: string,
  body: SubmitBookingRequest,
  idempotencyKey: string,
): Promise<BookingActionResult> {
  const token = await requireToken();
  return call(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/booking`, token, body, idempotencyKey },
    bookingActionResultSchema,
  );
}

/** POST /api/v1/applications/:id/booking/check (a supervisor other than the maker). Books, then pays out. */
export async function checkBooking(
  id: string,
  body: BookingActionRequest,
  idempotencyKey: string,
): Promise<BookingActionResult> {
  const token = await requireToken();
  return call(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/booking/check`, token, body, idempotencyKey },
    bookingActionResultSchema,
  );
}

/** POST /api/v1/applications/:id/booking/retry (loan operations, BOOKING_FAILED with the cause `unavailable`). */
export async function retryBooking(
  id: string,
  body: BookingActionRequest,
  idempotencyKey: string,
): Promise<BookingActionResult> {
  const token = await requireToken();
  return call(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/booking/retry`, token, body, idempotencyKey },
    bookingActionResultSchema,
  );
}

/** POST /api/v1/applications/:id/disbursement/retry (loan operations, BOOKED case whose payout failed as `unavailable` or never started). */
export async function retryDisbursement(
  id: string,
  body: BookingActionRequest,
  idempotencyKey: string,
): Promise<BookingActionResult> {
  const token = await requireToken();
  return call(
    { method: 'POST', path: `${API_V1_BASE_PATH}/applications/${encodeURIComponent(id)}/disbursement/retry`, token, body, idempotencyKey },
    bookingActionResultSchema,
  );
}
