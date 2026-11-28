import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import {
  type ApplicationDetail,
  type BookingActionResult,
  type BookingAttemptView,
  IDEMPOTENT_REPLAYED_HEADER,
  Role,
} from '@whitebank-lending-mvp/core';
import {
  CORE_BANKING_PORT,
  type CoreBankingPort,
  DISBURSEMENT_PORT,
  type Disbursement,
  type DisbursementPort,
  type LoanAccount,
  ServiceRejectedError,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import type { DataSource } from 'typeorm';
import type { Response } from 'supertest';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { resetApplications } from './support/applications';
import {
  type BookingTokens,
  bookingBody,
  checkBody,
  DESTINATION_F1,
  DESTINATION_F2,
  exceptionOf,
  holdApplicationRow,
  joelOfferAccepted,
  listBookingExceptions,
  listRows,
  mariaOfferAccepted,
  postBooking,
  postBookingRetry,
  postCheck,
  postPayoutRetry,
  readCase,
  rowFor,
  signInEveryoneWithFixtures,
  storedCase,
} from './support/booking-support';
import { apiPath } from './support/api-paths';
import { expectProblem, invalidFields } from './support/problem';
import { setUserRole } from './support/tokens';
import { createTestApp, ownerConnection, resetAndSeed, type TestApp } from './support/test-app';

/**
 * Task 6.3: the retry half of loan-booking (AIM-7) and of loan-disbursement (AIM-8), through the HTTP API and the
 * simulated core banking and disbursement services: `POST /booking/retry` and `POST /disbursement/retry`, the
 * races between a check, a booking retry and a payout retry, and the two retry rows of role-access.
 *
 * Test doubles: a Scenario that names one wraps the port the API itself uses (jest.spyOn on the adapter). The double
 * either calls the real simulated service and changes what comes back, refuses, or parks the call until the test
 * releases it. Faults are set through SimulatedServiceFaults, the existing test hook. The service timeout is 2
 * seconds, as the timeout Scenarios state. The "at the same time" Scenarios park both requests on a row lock held
 * by the owner login after their pre-checks, so the transaction's guard decides, not the pre-check.
 *
 * The `?view=booking-exceptions` lines of these Scenarios and the `actions.retryBooking` / `actions.retryDisbursement`
 * flags are asserted here too (task 7.3), through `expectListed` and `expectNotListed`; the case-page wording is a
 * page part and is not asserted. The list and flag Scenarios of their own are in booking-read.e2e-spec.ts.
 */
const SERVICE_TIMEOUT_MS = 2000;
const REPLAYED = IDEMPOTENT_REPLAYED_HEADER.toLowerCase();
const ACCOUNT_NUMBER = /^SIM-LA-\d{6}$/;
const PAYOUT_REFERENCE = /^SIM-DB-\d{6}$/;
const NO_PERSON = /Marco|Bautista|Ella|Reyes|Nina|Cruz|Lito|Ramos|Maria|Santos|Joel/;
const COMPLETED_BY_ANOTHER = 'completed by another request';
const ESCALATE = 'Retrying will not help. Escalate this case.';
const NOT_YET_DISBURSED = 'Booked, not yet disbursed';
const PAYOUT_NOT_STARTED = 'Booked, payout not started';
const BOOKING_FAILED_LABEL = 'Booking failed';

const MARCO = { displayName: 'Marco Bautista', roleLabel: 'Loan operations', kind: 'staff' };
const NINA = { displayName: 'Nina Cruz', roleLabel: 'Loan operations', kind: 'staff' };
const ELLA = { displayName: 'Ella Reyes', roleLabel: 'Loan operations supervisor', kind: 'staff' };

let testApp: TestApp;
let tokens: BookingTokens;
let owner: DataSource;
let faults: SimulatedServiceFaults;

beforeAll(async () => {
  testApp = await createTestApp({ env: { SIM_SERVICE_TIMEOUT_MS: String(SERVICE_TIMEOUT_MS) } });
  await resetAndSeed(testApp.app);
  owner = await ownerConnection(testApp.app);
  faults = testApp.app.get(SimulatedServiceFaults);
  tokens = await signInEveryoneWithFixtures(testApp);
}, 120_000);

beforeEach(async () => {
  await resetApplications(testApp);
  resetFaults();
});

afterEach(async () => {
  resetFaults();
  jest.restoreAllMocks();
  await setUserRole(testApp, SEED_IDS.staff.marcoBautista, Role.LoanOperations);
});

afterAll(async () => {
  await testApp.app.close();
});

function resetFaults(): void {
  for (const service of ['core_banking', 'disbursement', 'e_signature'] as const) {
    faults.setMode(service, 'normal');
  }
}

// ---------------------------------------------------------------------------
// Set-up
// ---------------------------------------------------------------------------

interface Pending {
  readonly id: string;
  readonly version: number;
  readonly destination: string;
  readonly offer: NonNullable<ApplicationDetail['offer']>;
}

async function submitted(accepted: ApplicationDetail, destination: string): Promise<Pending> {
  const response = await postBooking(testApp, tokens.marco, accepted.id, bookingBody(accepted.version, destination));
  expect(response.status).toBe(200);
  const result = response.body as BookingActionResult;
  expect(result.status).toBe('BOOKING_PENDING_CHECK');
  return { id: accepted.id, version: result.version, destination, offer: accepted.offer! };
}

/** Maria Santos (F1): BOOKING_PENDING_CHECK at version 5, submitted by Marco Bautista. */
async function mariaPending(): Promise<Pending> {
  return submitted(await mariaOfferAccepted(testApp, tokens), DESTINATION_F1);
}

/** Joel Reyes (F2): BOOKING_PENDING_CHECK at version 7, submitted by Marco Bautista. */
async function joelPending(): Promise<Pending> {
  return submitted(await joelOfferAccepted(testApp, tokens), DESTINATION_F2);
}

interface Placed {
  readonly id: string;
  /** The version the case is at now. */
  readonly version: number;
  /** The key of the check that put the case here. */
  readonly checkKey: string;
  readonly response: Response;
}

/** Ella's check while core banking is in outage, then core banking back to normal: BOOKING_FAILED, cause unavailable (outage). */
async function failedByOutage(pending: Pending, checkKey: string = randomUUID()): Promise<Placed> {
  faults.setMode('core_banking', 'outage');
  const response = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version), checkKey);
  faults.setMode('core_banking', 'normal');
  expect(response.status).toBe(200);
  expect(resultOf(response).status).toBe('BOOKING_FAILED');
  return { id: pending.id, version: resultOf(response).version, checkKey, response };
}

/** Ella's check while the disbursement service is in outage, then back to normal: BOOKED, one failed payout attempt. */
async function bookedAfterPayoutOutage(pending: Pending, checkKey: string = randomUUID()): Promise<Placed> {
  faults.setMode('disbursement', 'outage');
  const response = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version), checkKey);
  faults.setMode('disbursement', 'normal');
  expect(response.status).toBe(200);
  expect(resultOf(response).status).toBe('BOOKED');
  return { id: pending.id, version: resultOf(response).version, checkKey, response };
}

// ---------------------------------------------------------------------------
// Reading and asserting
// ---------------------------------------------------------------------------

type Entry = ApplicationDetail['history'][number];

const resultOf = (response: { body: unknown }): BookingActionResult => response.body as BookingActionResult;
const attemptsOf = (response: { body: unknown }): readonly BookingAttemptView[] => resultOf(response).outcome as readonly BookingAttemptView[];
const bookAttempts = (attempts: readonly BookingAttemptView[]): BookingAttemptView[] => attempts.filter((attempt) => attempt.kind === 'book');
const payoutAttempts = (attempts: readonly BookingAttemptView[]): BookingAttemptView[] => attempts.filter((attempt) => attempt.kind === 'disburse');
const payoutAttemptsOf = (detail: ApplicationDetail): BookingAttemptView[] => payoutAttempts(detail.booking?.attempts ?? []);
const bookAttemptsOf = (detail: ApplicationDetail): BookingAttemptView[] => bookAttempts(detail.booking?.attempts ?? []);

const entryFor = (detail: ApplicationDetail, from: string, to: string): Entry[] =>
  detail.history.filter((entry) => entry.fromStatus === from && entry.toStatus === to);

const retryReason = (accountNumber: string): string =>
  `Booking retried with the same key; the earlier check stands. Loan account ${accountNumber} (Simulated core banking).`;

const disbursedReason = (reference: string, net = '147,000.00', fee = '3,000.00'): string =>
  `Disbursed ₱${net} net of the ₱${fee} processing fee. Reference ${reference} (Simulated disbursement).`;

async function rows<T = Record<string, unknown>>(sql: string, parameters: unknown[] = []): Promise<T[]> {
  return owner.query(sql, parameters);
}

/** Everything a refused or replayed request must leave alone: the case, its checks, attempts and request outcomes. */
async function snapshot(id: string): Promise<unknown> {
  return {
    case: await storedCase(testApp, id),
    checks: await rows('SELECT checker_id, idempotency_key FROM booking_checks WHERE application_id = $1 ORDER BY created_at', [id]),
    attempts: await rows('SELECT sequence, kind, outcome, request_key FROM booking_attempts WHERE application_id = $1 ORDER BY sequence', [id]),
    outcomes: await rows('SELECT request_key FROM booking_request_outcomes WHERE application_id = $1', [id]),
  };
}

const attemptRows = (id: string, kind?: 'book' | 'disburse'): Promise<{ kind: string; outcome: string; request_key: string }[]> =>
  kind
    ? rows('SELECT kind, outcome, request_key FROM booking_attempts WHERE application_id = $1 AND kind = $2 ORDER BY sequence', [id, kind])
    : rows('SELECT kind, outcome, request_key FROM booking_attempts WHERE application_id = $1 ORDER BY sequence', [id]);

interface CoreAccountRow {
  account_number: string;
  idempotency_key: string;
}

const coreAccounts = (id: string): Promise<CoreAccountRow[]> =>
  rows<CoreAccountRow>('SELECT account_number, idempotency_key FROM core_sim.loan_accounts WHERE external_reference = $1', [id]);

interface CorePayoutRow {
  reference: string;
  idempotency_key: string;
  amount: string;
  destination_account: string;
  account_number: string;
}

const corePayouts = (id: string): Promise<CorePayoutRow[]> =>
  rows<CorePayoutRow>(
    `SELECT d.reference, d.idempotency_key, d.amount, d.destination_account, a.account_number
       FROM core_sim.disbursements d JOIN core_sim.loan_accounts a ON a.id = d.loan_account_id WHERE a.external_reference = $1`,
    [id],
  );

const storedBookingKeys = async (id: string): Promise<{ booking_key: string; disbursement_key: string }> =>
  (await rows<{ booking_key: string; disbursement_key: string }>('SELECT booking_key, disbursement_key FROM bookings WHERE application_id = $1', [id]))[0]!;

/**
 * Both requests are waiting on the held row, not still reading. pg_stat_activity cuts the retry's long application
 * SELECT before its locking clause, so the statement text cannot be told apart here; the wait event can: only a write or
 * a locking read waits on another transaction's row lock ("transactionid", or "tuple" when queued behind a waiter),
 * and a plain read never does.
 */
async function expectParkedOnTheRowLock(): Promise<void> {
  const waits = await rows<{ wait_event: string }>(
    `SELECT wait_event FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`,
  );
  expect(waits.length).toBeGreaterThanOrEqual(2);
  expect(waits.filter((wait) => !['transactionid', 'tuple'].includes(wait.wait_event))).toEqual([]);
}

/** Spies on every call to the simulated core and the payout service, starting from zero calls. */
function watchServices(): {
  expectNone: () => void;
  createCalls: () => jest.SpyInstance;
  disburseCalls: () => jest.SpyInstance;
} {
  const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
  const payout = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
  const create = jest.spyOn(core, 'createLoanAccount');
  const disburse = jest.spyOn(payout, 'disburse');
  const spies = [create, jest.spyOn(core, 'quote'), jest.spyOn(core, 'findLoanAccount'), disburse];
  spies.forEach((spy) => spy.mockClear());
  return {
    expectNone: () => {
      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
      }
    },
    createCalls: () => create,
    disburseCalls: () => disburse,
  };
}

/** A test double of the core: the real simulated core answers, and `change` alters what comes back. */
function coreReturns(change: (account: LoanAccount) => LoanAccount): void {
  const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
  const original = core.createLoanAccount.bind(core);
  jest.spyOn(core, 'createLoanAccount').mockImplementation(async (request, options) => change(await original(request, options)));
}

/** A test double of the disbursement adapter: the real service pays, and `change` alters what comes back. */
function payoutReturns(change: (payout: Disbursement) => Disbursement): void {
  const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
  const original = service.disburse.bind(service);
  jest.spyOn(service, 'disburse').mockImplementation(async (request, options) => change(await original(request, options)));
}

/** A test double of the disbursement adapter that lets the service store the payout and then fails the call as unavailable (timeout), once. */
function payoutStoredThenTimedOut(): void {
  const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
  const original = service.disburse.bind(service);
  jest.spyOn(service, 'disburse').mockImplementationOnce(async (request, options) => {
    await original(request, options);
    throw new ServiceUnavailableError('disbursement', 'timeout');
  });
}

/** One parked call: `reached` settles when the call has arrived; `release()` lets it through to the real service, `release(error)` fails it instead. */
interface Hold {
  readonly reached: Promise<void>;
  readonly release: (failure?: Error) => void;
}

function makeHolds(count: number): { holds: Hold[]; gates: Promise<Error | undefined>[]; arrivals: (() => void)[] } {
  const holds: Hold[] = [];
  const gates: Promise<Error | undefined>[] = [];
  const arrivals: (() => void)[] = [];
  for (let i = 0; i < count; i += 1) {
    let release!: (failure?: Error) => void;
    let arrive!: () => void;
    gates.push(new Promise<Error | undefined>((resolve) => (release = (failure) => resolve(failure))));
    holds.push({
      reached: new Promise<void>((resolve) => (arrive = resolve)),
      release: (failure) => release(failure),
    });
    arrivals.push(arrive);
  }
  return { holds, gates, arrivals };
}

/** Parks the first `count` payout calls, in the order they arrive; later calls go straight to the real service. */
function holdPayoutCalls(count: number): Hold[] {
  const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
  const original = service.disburse.bind(service);
  const { holds, gates, arrivals } = makeHolds(count);
  let calls = 0;
  jest.spyOn(service, 'disburse').mockImplementation(async (request, options) => {
    const mine = calls;
    calls += 1;
    if (mine >= count) return original(request, options);
    arrivals[mine]!();
    const failure = await gates[mine]!;
    if (failure) throw failure;
    return original(request, options);
  });
  return holds;
}

/** Parks the first `count` calls that create a loan account, in the order they arrive. */
function holdCoreCalls(count: number): Hold[] {
  const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
  const original = core.createLoanAccount.bind(core);
  const { holds, gates, arrivals } = makeHolds(count);
  let calls = 0;
  jest.spyOn(core, 'createLoanAccount').mockImplementation(async (request, options) => {
    const mine = calls;
    calls += 1;
    if (mine >= count) return original(request, options);
    arrivals[mine]!();
    const failure = await gates[mine]!;
    if (failure) throw failure;
    return original(request, options);
  });
  return holds;
}

/** Waits until the held call has arrived, or fails at once with what the request answered if it finished without reaching it. */
async function untilReached(hold: Hold, request: Promise<Response>): Promise<void> {
  const early = request.then((response) => {
    throw new Error(`The request finished before its call was held: ${response.status} ${JSON.stringify(response.body).slice(0, 300)}`);
  });
  early.catch(() => undefined);
  await Promise.race([hold.reached, early]);
}

async function timed<T>(call: Promise<T>): Promise<{ response: T; elapsedMs: number }> {
  const started = Date.now();
  const response = await call;
  return { response, elapsedMs: Date.now() - started };
}

function expectAboutTwoSeconds(elapsedMs: number): void {
  expect(elapsedMs).toBeGreaterThanOrEqual(SERVICE_TIMEOUT_MS - 100);
  expect(elapsedMs).toBeLessThan(SERVICE_TIMEOUT_MS * 3);
}

/** Marco's and Ella's booking exceptions lists hold the case, worded `label` with a cause text that contains `cause` (null: no cause). */
async function expectListed(id: string, label: string, cause: string | null): Promise<void> {
  const exception = exceptionOf(rowFor(listRows(await listBookingExceptions(testApp, tokens.marco)), id));
  expect(exception?.label).toBe(label);
  if (cause === null) {
    expect(exception?.cause).toBeNull();
  } else {
    expect(exception?.cause).toContain(cause);
  }
  const forElla = exceptionOf(rowFor(listRows(await listBookingExceptions(testApp, tokens.ella)), id));
  expect(forElla).toEqual(exception);
}

async function expectNotListed(id: string): Promise<void> {
  expect(rowFor(listRows(await listBookingExceptions(testApp, tokens.marco)), id)).toBeUndefined();
  expect(rowFor(listRows(await listBookingExceptions(testApp, tokens.ella)), id)).toBeUndefined();
}

/** The retry flags Marco's case page would offer. */
async function marcoFlags(id: string): Promise<{ retryBooking: boolean; retryDisbursement: boolean }> {
  const { actions } = await readCase(testApp, tokens.marco, id);
  return { retryBooking: actions.retryBooking, retryDisbursement: actions.retryDisbursement };
}

function expectRetryNotAvailable(response: Response, cause: 'rejected' | 'mismatch'): void {
  const problem = expectProblem(response, 409, 'RETRY_NOT_AVAILABLE');
  expect(problem.title).toBe("This can't be retried");
  expect(problem.detail).toContain(`"${cause}"`);
  expect(problem.detail).toContain(ESCALATE);
}

// ===========================================================================
// loan-booking: Loan operations retries an unavailable booking with the same key
// ===========================================================================

describe('loan-booking: loan operations retries an unavailable booking with the same key', () => {
  it('Marco retries after an outage', async () => {
    const maria = await mariaPending();
    const watch = watchServices();
    const failed = await failedByOutage(maria);
    const checkRequest = watch.createCalls().mock.calls[0]![0];

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version));

    expect(response.status).toBe(200);
    const calls = watch.createCalls().mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]![0]).toEqual(checkRequest);
    expect(calls[1]![0].idempotencyKey).toBe((await storedBookingKeys(maria.id)).booking_key);
    const accounts = await coreAccounts(maria.id);
    expect(accounts).toHaveLength(1);
    const accountNumber = accounts[0]!.account_number;
    expect(accountNumber).toMatch(ACCOUNT_NUMBER);
    const read = await readCase(testApp, tokens.marco, maria.id);
    const entries = entryFor(read, 'BOOKING_FAILED', 'BOOKED');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: MARCO, reason: retryReason(accountNumber) });
    expect(entries[0]!.reason).not.toMatch(NO_PERSON);
    expect(read.booking?.checker).toMatchObject({ displayName: 'Ella Reyes' });
    expect(await owner.query('SELECT 1 FROM booking_checks WHERE application_id = $1', [maria.id])).toHaveLength(1);
    await expectNotListed(maria.id);
    expect(await marcoFlags(maria.id)).toEqual({ retryBooking: false, retryDisbursement: false });
  });

  it('Timeout after commit, then a safe retry', async () => {
    const maria = await mariaPending();
    faults.setMode('core_banking', 'timeout_after_commit');
    const failed = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    faults.setMode('core_banking', 'normal');
    expect(resultOf(failed).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(failed).at(-1)).toMatchObject({ outcome: 'unavailable', unavailableCause: 'timeout' });
    const held = await coreAccounts(maria.id);
    expect(held).toHaveLength(1);
    const accountA = held[0]!.account_number;

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(resultOf(failed).version));

    expect(response.status).toBe(200);
    expect(bookAttempts(attemptsOf(response))[0]).toMatchObject({ outcome: 'succeeded', accountNumber: accountA });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.loanAccount).toMatchObject({ status: 'available', account: { accountNumber: accountA } });
    const entries = entryFor(read, 'BOOKING_FAILED', 'BOOKED');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: MARCO, reason: retryReason(accountA) });
    expect((await coreAccounts(maria.id)).map((row) => row.account_number)).toEqual([accountA]);
  });

  it('Retry during a continuing outage', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    faults.setMode('core_banking', 'outage');
    const before = (await storedCase(testApp, maria.id)).history;

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version));

    expect(response.status).toBe(200);
    expect(resultOf(response)).toMatchObject({ applicationId: maria.id, status: 'BOOKING_FAILED', version: failed.version });
    expect(attemptsOf(response)).toHaveLength(1);
    expect(attemptsOf(response)[0]).toMatchObject({ kind: 'book', outcome: 'unavailable', unavailableCause: 'outage' });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.booking?.attempts).toHaveLength(2);
    for (const attempt of read.booking!.attempts) {
      expect(attempt).toMatchObject({ outcome: 'unavailable', unavailableCause: 'outage' });
      expect(Number.isNaN(Date.parse(attempt.createdAt))).toBe(false);
    }
    expect(Date.parse(read.booking!.attempts[0]!.createdAt)).toBeLessThanOrEqual(Date.parse(read.booking!.attempts[1]!.createdAt));
    expect(read.booking!.attempts.map((attempt) => attempt.sequence)).toEqual([1, 2]);
    expect((await storedCase(testApp, maria.id)).history).toBe(before);
    await expectListed(maria.id, BOOKING_FAILED_LABEL, 'outage');
    expect(await marcoFlags(maria.id)).toEqual({ retryBooking: true, retryDisbursement: false });
  });

  it('Retry that times out', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    faults.setMode('core_banking', 'timeout');

    const { response, elapsedMs } = await timed(postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version)));

    expect(response.status).toBe(200);
    expectAboutTwoSeconds(elapsedMs);
    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(response)).toHaveLength(1);
    expect(attemptsOf(response)[0]).toMatchObject({ kind: 'book', outcome: 'unavailable', unavailableCause: 'timeout' });
    await expectListed(maria.id, BOOKING_FAILED_LABEL, 'timeout');
    expect((await marcoFlags(maria.id)).retryBooking).toBe(true);
  });

  it('Booking retry ends rejected', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    expect(failed.version).toBe(6);
    const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
    const refuse = jest.spyOn(core, 'createLoanAccount').mockRejectedValue(new ServiceRejectedError('core_banking', 'INVALID_REQUEST'));
    const historyBefore = (await storedCase(testApp, maria.id)).history;

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(response)).toHaveLength(1);
    expect(attemptsOf(response)[0]).toMatchObject({ kind: 'book', outcome: 'rejected', rejectionCode: 'INVALID_REQUEST' });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read).toMatchObject({ status: 'BOOKING_FAILED', version: 6 });
    expect(read.booking?.attempts).toHaveLength(2);
    expect(read.booking?.attempts.at(-1)?.outcome).toBe('rejected');
    expect((await storedCase(testApp, maria.id)).history).toBe(historyBefore);
    const callsBefore = refuse.mock.calls.length;

    const again = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expectRetryNotAvailable(again, 'rejected');
    expect(refuse.mock.calls).toHaveLength(callsBefore);
    await expectListed(maria.id, BOOKING_FAILED_LABEL, 'rejected (INVALID_REQUEST)');
    expect((await marcoFlags(maria.id)).retryBooking).toBe(false);
  });

  it('Booking retry ends mismatch', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    expect(failed.version).toBe(6);
    coreReturns((account) => ({ ...account, interest: '43200.01' }));
    const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
    const historyBefore = (await storedCase(testApp, maria.id)).history;

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(response)).toHaveLength(1);
    const attempt = attemptsOf(response)[0]!;
    expect(attempt).toMatchObject({ kind: 'book', outcome: 'mismatch', mismatchFields: ['interest'] });
    expect(attempt.accountNumber).toBe((await coreAccounts(maria.id))[0]?.account_number);
    expect(attempt.accountNumber).toMatch(ACCOUNT_NUMBER);
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read).toMatchObject({ status: 'BOOKING_FAILED', version: 6 });
    expect(read.booking?.attempts).toHaveLength(2);
    expect(read.booking?.attempts.at(-1)?.outcome).toBe('mismatch');
    expect((await storedCase(testApp, maria.id)).history).toBe(historyBefore);
    const callsBefore = (core.createLoanAccount as jest.Mock).mock.calls.length;

    const again = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expectRetryNotAvailable(again, 'mismatch');
    expect((core.createLoanAccount as jest.Mock).mock.calls).toHaveLength(callsBefore);
    await expectListed(maria.id, BOOKING_FAILED_LABEL, 'mismatch (interest)');
    expect((await marcoFlags(maria.id)).retryBooking).toBe(false);
  });

  it('Failed retry after another request moved the case', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    expect(failed.version).toBe(6);
    const [held] = holdCoreCalls(1);
    const marcoKey = randomUUID();

    const marcoRetry = postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6), marcoKey);
    await untilReached(held!, marcoRetry);
    const ninaRetry = await postBookingRetry(testApp, tokens.nina, maria.id, checkBody(6));
    expect(ninaRetry.status).toBe(200);
    held!.release(new ServiceUnavailableError('core_banking', 'outage'));
    const marcoResponse = await marcoRetry;

    expectProblem(marcoResponse, 409, 'CONCURRENT_UPDATE');
    expect((await attemptRows(maria.id)).filter((row) => row.request_key === marcoKey)).toEqual([]);
    const read = await readCase(testApp, tokens.nina, maria.id);
    expect(read.status).toBe('DISBURSED');
    const entries = entryFor(read, 'BOOKING_FAILED', 'BOOKED');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: NINA });
    expect((await attemptRows(maria.id, 'book')).filter((row) => row.outcome === 'succeeded')).toHaveLength(1);
  });
});

// ===========================================================================
// loan-booking: A booking retry is refused when it cannot help or the user may not make it
// ===========================================================================

describe('loan-booking: a booking retry is refused when it cannot help or the user may not make it', () => {
  it('Supervisor tries to retry', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.ella, maria.id, checkBody(failed.version));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Loan officer tries to retry', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.paolo, maria.id, checkBody(failed.version));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Retrying a rejected booking', async () => {
    const maria = await mariaPending();
    const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
    await core.createLoanAccount({
      tenantId: SEED_IDS.tenant,
      idempotencyKey: randomUUID(),
      externalReference: maria.id,
      borrowerReference: SEED_IDS.applicants.mariaSantos,
      principal: maria.offer.amount,
      tenorMonths: maria.offer.tenorMonths,
      monthlyAddOnRatePercent: maria.offer.monthlyAddOnRatePercent,
      processingFeeRatePercent: maria.offer.processingFeeRatePercent,
    });
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(attemptsOf(checked).at(-1)).toMatchObject({ outcome: 'rejected', rejectionCode: 'ALREADY_BOOKED' });
    expect(resultOf(checked).version).toBe(6);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expectRetryNotAvailable(response, 'rejected');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Retrying a mismatched booking', async () => {
    const maria = await mariaPending();
    coreReturns((account) => ({ ...account, interest: '43200.01' }));
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(attemptsOf(checked).at(-1)).toMatchObject({ outcome: 'mismatch' });
    jest.restoreAllMocks();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expectRetryNotAvailable(response, 'mismatch');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Retry from a stale page', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    expect(failed.version).toBe(6);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(5));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Booking retry on a disbursed case', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const retried = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version));
    expect(resultOf(retried)).toMatchObject({ status: 'DISBURSED', version: 8 });
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(8));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    expect(await storedCase(testApp, maria.id)).toMatchObject({ status: 'DISBURSED', version: 8 });
  });

  it('a booking retry on a case still waiting for its check is refused with INVALID_STATUS_TRANSITION', async () => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(maria.version));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('a role refusal comes before a stale-version refusal', async () => {
    const maria = await mariaPending();
    await failedByOutage(maria);

    const response = await postBookingRetry(testApp, tokens.ella, maria.id, checkBody(1));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
  });

  it('a stale-version refusal comes before the refusal that the cause cannot be retried', async () => {
    const maria = await mariaPending();
    coreReturns((account) => ({ ...account, interest: '43200.01' }));
    await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    jest.restoreAllMocks();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(5));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
  });

  it('a booking retry for a case that does not exist is 404 and sends nothing to the core', async () => {
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, randomUUID(), checkBody(1));

    expectProblem(response, 404, 'NOT_FOUND');
    watch.expectNone();
  });
});

// ===========================================================================
// loan-booking: Checking and retrying a booking are idempotent (retry part)
// ===========================================================================

describe('loan-booking: retrying a booking is idempotent', () => {
  it('Retry sent twice', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const key = randomUUID();
    const first = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), key);
    expect(first.status).toBe(200);
    expect(first.headers[REPLAYED]).toBeUndefined();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const second = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), key);

    expect(second.status).toBe(200);
    expect(second.headers[REPLAYED]).toBe('true');
    expect(second.body).toEqual(first.body);
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(entryFor(read, 'BOOKING_FAILED', 'BOOKED')).toHaveLength(1);
    expect(await coreAccounts(maria.id)).toHaveLength(1);
  });

  it('A replayed failed retry does not call the core', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    faults.setMode('core_banking', 'outage');
    const key = randomUUID();
    const first = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), key);
    expect(resultOf(first).status).toBe('BOOKING_FAILED');
    faults.setMode('core_banking', 'normal');
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const second = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), key);

    expect(second.status).toBe(200);
    expect(second.headers[REPLAYED]).toBe('true');
    expect(second.body).toEqual(first.body);
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    expect(await storedCase(testApp, maria.id)).toMatchObject({ status: 'BOOKING_FAILED', version: failed.version });
    expect(await attemptRows(maria.id, 'book')).toHaveLength(2);
    expect(await coreAccounts(maria.id)).toEqual([]);
  });

  it('Same retry key from another loan operations user', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const key = randomUUID();
    expect((await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), key)).status).toBe(200);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.nina, maria.id, checkBody(failed.version), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('the same retry key with another version is IDEMPOTENCY_KEY_REUSED and changes nothing', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    faults.setMode('core_banking', 'outage');
    const key = randomUUID();
    expect((await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), key)).status).toBe(200);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version + 1), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it("the supervisor's check key reused for a booking retry is IDEMPOTENCY_KEY_REUSED and changes nothing", async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), failed.checkKey);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it.each([
    ['no Idempotency-Key header', null],
    ['an empty Idempotency-Key', ''],
    ['an Idempotency-Key that is not a UUID', 'not-a-uuid'],
    ['an Idempotency-Key that is a UUID with a suffix', `${randomUUID()}-x`],
  ])('Missing idempotency key on check or retry, booking retry: %s is 422 with a field error for Idempotency-Key, the core receives no request and nothing is stored', async (_label, key) => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), key);

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toContain('Idempotency-Key');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it.each([
    ['no version', {}],
    ['a version of 0', { version: 0 }],
    ['a negative version', { version: -1 }],
    ['a fractional version', { version: 5.5 }],
    ['a version sent as a string', { version: '6' }],
    ['an unknown extra field', { version: 6, force: true }],
  ])('a booking retry with %s is 422 and nothing is sent to the core', async (_label, body) => {
    const maria = await mariaPending();
    await failedByOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, body);

    expectProblem(response, 422, 'VALIDATION_FAILED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });
});

// ===========================================================================
// loan-booking: Concurrent retries on one case have one winner
// ===========================================================================

describe('loan-booking: concurrent retries on one case have one winner', () => {
  it('Two retries at the same time', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    expect(failed.version).toBe(6);
    const barrier = await holdApplicationRow(owner, maria.id);
    let responses: Response[];
    try {
      const first = postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6));
      const second = postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6));
      await barrier.untilBlocked(2);
      await expectParkedOnTheRowLock();
      await barrier.release();
      responses = await Promise.all([first, second]);
    } finally {
      await barrier.release();
    }

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expectProblem(responses.find((response) => response.status === 409)!, 409, 'CONCURRENT_UPDATE');
    expect(await coreAccounts(maria.id)).toHaveLength(1);
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(entryFor(read, 'BOOKING_FAILED', 'BOOKED')).toHaveLength(1);
    expect((await attemptRows(maria.id, 'book')).filter((row) => row.outcome === 'succeeded')).toHaveLength(1);
    expect(await owner.query('SELECT 1 FROM booking_checks WHERE application_id = $1', [maria.id])).toHaveLength(1);
  });

  it('Retry booking button disabled while pending: the same retry sent twice at once with one key books once', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const key = randomUUID();

    const [a, b] = await Promise.all([
      postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), key),
      postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version), key),
    ]);

    expect([a.status, b.status]).toEqual([200, 200]);
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(entryFor(read, 'BOOKING_FAILED', 'BOOKED')).toHaveLength(1);
    expect(await coreAccounts(maria.id)).toHaveLength(1);
    expect((await attemptRows(maria.id, 'book')).filter((row) => row.outcome === 'succeeded')).toHaveLength(1);
  });
});

// ===========================================================================
// loan-disbursement: the payout after a booking retry
// ===========================================================================

describe('loan-disbursement: the payout after a booking retry', () => {
  it('Payout after a successful booking retry', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version));

    expect(response.status).toBe(200);
    expect(resultOf(response)).toMatchObject({ applicationId: maria.id, status: 'DISBURSED', version: 8 });
    const reference = payoutAttempts(attemptsOf(response))[0]?.disbursementReference;
    expect(reference).toMatch(PAYOUT_REFERENCE);
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.history[0]).toMatchObject({
      fromStatus: 'BOOKED',
      toStatus: 'DISBURSED',
      actor: MARCO,
      reason: disbursedReason(reference!),
    });
    expect(read.history[0]!.reason).not.toMatch(NO_PERSON);
    expect(read.history[1]).toMatchObject({ fromStatus: 'BOOKING_FAILED', toStatus: 'BOOKED', actor: MARCO });
    expect(await corePayouts(maria.id)).toHaveLength(1);
  });

  it('A payout mismatch cannot be retried', async () => {
    const maria = await mariaPending();
    payoutReturns((payout) => ({ ...payout, amount: '147000.01' }));
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(resultOf(checked)).toMatchObject({ status: 'BOOKED', version: 6 });
    jest.restoreAllMocks();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expectRetryNotAvailable(response, 'mismatch');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    expect((await storedCase(testApp, maria.id)).status).toBe('BOOKED');
    await expectListed(maria.id, NOT_YET_DISBURSED, 'mismatch (amount)');
    expect((await marcoFlags(maria.id)).retryDisbursement).toBe(false);
  });

  it('Payout fails after a booking retry', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    faults.setMode('disbursement', 'outage');

    const response = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(failed.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKED');
    expect(payoutAttempts(attemptsOf(response))).toHaveLength(1);
    expect(payoutAttempts(attemptsOf(response))[0]).toMatchObject({ outcome: 'unavailable', unavailableCause: 'outage' });
    const payouts = await attemptRows(maria.id, 'disburse');
    expect(payouts).toHaveLength(1);
    expect(payouts[0]).toMatchObject({ outcome: 'unavailable' });
    expect(await corePayouts(maria.id)).toEqual([]);
    await expectListed(maria.id, NOT_YET_DISBURSED, 'outage');
    expect(await marcoFlags(maria.id)).toEqual({ retryBooking: false, retryDisbursement: true });
  });
});

// ===========================================================================
// loan-disbursement: Loan operations retries a failed payout with the same key
// ===========================================================================

describe('loan-disbursement: loan operations retries a failed payout with the same key', () => {
  it('Marco retries the payout', async () => {
    const maria = await mariaPending();
    const booked = await bookedAfterPayoutOutage(maria);
    expect(booked.version).toBe(6);

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expect(response.status).toBe(200);
    expect(resultOf(response)).toMatchObject({ applicationId: maria.id, status: 'DISBURSED', version: 7 });
    const reference = payoutAttempts(attemptsOf(response))[0]?.disbursementReference;
    expect(reference).toMatch(PAYOUT_REFERENCE);
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.disbursement).toMatchObject({ netAmount: '147000.00', destinationAccount: '100200300401', reference });
    expect(read.history[0]).toMatchObject({ fromStatus: 'BOOKED', toStatus: 'DISBURSED', actor: MARCO, reason: disbursedReason(reference!) });
    expect(read.history[0]!.reason).not.toMatch(NO_PERSON);
    expect(await corePayouts(maria.id)).toHaveLength(1);
    await expectNotListed(maria.id);
    expect(await marcoFlags(maria.id)).toEqual({ retryBooking: false, retryDisbursement: false });
  });

  it('Payout that was made but not confirmed', async () => {
    const maria = await mariaPending();
    payoutStoredThenTimedOut();
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(resultOf(checked)).toMatchObject({ status: 'BOOKED', version: 6 });
    expect(payoutAttempts(attemptsOf(checked))[0]).toMatchObject({ outcome: 'unavailable', unavailableCause: 'timeout' });
    const stored = await corePayouts(maria.id);
    expect(stored).toHaveLength(1);

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('DISBURSED');
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.disbursement?.reference).toBe(stored[0]!.reference);
    expect(await corePayouts(maria.id)).toHaveLength(1);
  });

  it('Booked case whose payout never started', async () => {
    const maria = await mariaPending();
    const payout = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
    // The fixture stops Ella's check after the booking committed: the first payout call dies before it reaches the service.
    jest.spyOn(payout, 'disburse').mockRejectedValueOnce(new Error('test fixture: the request stopped after the booking committed'));
    const stopped = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(stopped.status).toBe(500);
    expect(await storedCase(testApp, maria.id)).toMatchObject({ status: 'BOOKED', version: 6 });
    expect(await attemptRows(maria.id, 'disburse')).toEqual([]);
    await expectListed(maria.id, PAYOUT_NOT_STARTED, null);
    expect(await marcoFlags(maria.id)).toEqual({ retryBooking: false, retryDisbursement: true });

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('DISBURSED');
    const reference = payoutAttempts(attemptsOf(response))[0]?.disbursementReference;
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.history[0]).toMatchObject({ fromStatus: 'BOOKED', toStatus: 'DISBURSED', actor: MARCO, reason: disbursedReason(reference!) });
    expect(await corePayouts(maria.id)).toHaveLength(1);
    await expectNotListed(maria.id);
  });
});

// ===========================================================================
// loan-disbursement: A payout retry that fails records its attempt and keeps the case booked
// ===========================================================================

describe('loan-disbursement: a payout retry that fails records its attempt and keeps the case booked', () => {
  it('Retry while the service is still unavailable', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    faults.setMode('disbursement', 'outage');
    const historyBefore = (await storedCase(testApp, maria.id)).history;

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expect(response.status).toBe(200);
    expect(resultOf(response)).toMatchObject({ status: 'BOOKED', version: 6 });
    expect(payoutAttempts(attemptsOf(response))[0]).toMatchObject({ outcome: 'unavailable', unavailableCause: 'outage' });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(payoutAttemptsOf(read)).toHaveLength(2);
    for (const attempt of payoutAttemptsOf(read)) {
      expect(attempt).toMatchObject({ outcome: 'unavailable', unavailableCause: 'outage' });
    }
    expect((await storedCase(testApp, maria.id)).history).toBe(historyBefore);
    expect(await corePayouts(maria.id)).toEqual([]);
    await expectListed(maria.id, NOT_YET_DISBURSED, 'outage');
    expect((await marcoFlags(maria.id)).retryDisbursement).toBe(true);
  });

  it('Retry that times out', async () => {
    const joel = await joelPending();
    const booked = await bookedAfterPayoutOutage(joel);
    expect(booked.version).toBe(8);
    faults.setMode('disbursement', 'timeout');

    const { response, elapsedMs } = await timed(postPayoutRetry(testApp, tokens.marco, joel.id, checkBody(8)));

    expect(response.status).toBe(200);
    expectAboutTwoSeconds(elapsedMs);
    expect(resultOf(response).status).toBe('BOOKED');
    const latest = payoutAttempts(attemptsOf(response)).at(-1);
    expect(latest).toMatchObject({ outcome: 'unavailable', unavailableCause: 'timeout' });
    expect(payoutAttemptsOf(await readCase(testApp, tokens.marco, joel.id))).toHaveLength(2);
    await expectListed(joel.id, NOT_YET_DISBURSED, 'timeout');
    expect((await marcoFlags(joel.id)).retryDisbursement).toBe(true);
  });

  it('Payout retry ends rejected', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
    const refuse = jest.spyOn(service, 'disburse').mockRejectedValue(new ServiceRejectedError('disbursement', 'ALREADY_DISBURSED'));
    refuse.mockClear();
    const historyBefore = (await storedCase(testApp, maria.id)).history;

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expect(response.status).toBe(200);
    expect(resultOf(response)).toMatchObject({ status: 'BOOKED', version: 6 });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(payoutAttemptsOf(read)).toHaveLength(2);
    expect(payoutAttemptsOf(read).at(-1)).toMatchObject({ outcome: 'rejected', rejectionCode: 'ALREADY_DISBURSED' });
    expect((await storedCase(testApp, maria.id)).history).toBe(historyBefore);
    const callsBefore = refuse.mock.calls.length;

    const again = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expectProblem(again, 409, 'RETRY_NOT_AVAILABLE');
    expect(refuse.mock.calls).toHaveLength(callsBefore);
    expect(await storedCase(testApp, maria.id)).toMatchObject({ status: 'BOOKED', version: 6 });
    await expectListed(maria.id, NOT_YET_DISBURSED, 'rejected (ALREADY_DISBURSED)');
    expect((await marcoFlags(maria.id)).retryDisbursement).toBe(false);
  });

  it('Payout retry ends mismatch', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    payoutReturns((payout) => ({ ...payout, amount: '147000.01' }));
    const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
    const historyBefore = (await storedCase(testApp, maria.id)).history;

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expect(response.status).toBe(200);
    expect(resultOf(response)).toMatchObject({ status: 'BOOKED', version: 6 });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(payoutAttemptsOf(read)).toHaveLength(2);
    const latest = payoutAttemptsOf(read).at(-1)!;
    expect(latest).toMatchObject({ outcome: 'mismatch', mismatchFields: ['amount'] });
    expect(latest.accountNumber).toBe(bookAttemptsOf(read)[0]!.accountNumber);
    expect((await storedCase(testApp, maria.id)).history).toBe(historyBefore);
    const callsBefore = (service.disburse as jest.Mock).mock.calls.length;

    const again = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expectRetryNotAvailable(again, 'mismatch');
    expect((service.disburse as jest.Mock).mock.calls).toHaveLength(callsBefore);
    await expectListed(maria.id, NOT_YET_DISBURSED, 'mismatch (amount)');
    expect((await marcoFlags(maria.id)).retryDisbursement).toBe(false);
  });

  it('Failed payout retry after the case was disbursed meanwhile', async () => {
    const maria = await mariaPending();
    const [checkPayout, retryPayout] = holdPayoutCalls(2);
    const checkKey = randomUUID();
    const retryKey = randomUUID();

    const check = postCheck(testApp, tokens.ella, maria.id, checkBody(5), checkKey);
    await untilReached(checkPayout!, check);
    const retry = postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), retryKey);
    await untilReached(retryPayout!, retry);
    checkPayout!.release();
    const checkResponse = await check;
    expect(resultOf(checkResponse)).toMatchObject({ status: 'DISBURSED', version: 7 });
    retryPayout!.release(new ServiceUnavailableError('disbursement', 'outage'));
    const retryResponse = await retry;

    expectProblem(retryResponse, 409, 'CONCURRENT_UPDATE');
    const payouts = await attemptRows(maria.id, 'disburse');
    expect(payouts).toHaveLength(1);
    expect(payouts[0]!.request_key).toBe(checkKey);
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read).toMatchObject({ status: 'DISBURSED', version: 7 });
    const entries = entryFor(read, 'BOOKED', 'DISBURSED');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: ELLA });
    expect(await corePayouts(maria.id)).toHaveLength(1);
  });
});

// ===========================================================================
// loan-disbursement: Only loan operations retries a payout, and only when the cause allows it
// ===========================================================================

describe('loan-disbursement: only loan operations retries a payout, and only when the cause allows it', () => {
  it('Supervisor tries to retry the payout', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.ella, maria.id, checkBody(6));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Loan officer tries to retry the payout', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.paolo, maria.id, checkBody(6));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Retry on a case that is not booked', async () => {
    const joel = await joelOfferAccepted(testApp, tokens);
    expect(joel.version).toBe(6);
    const before = await snapshot(joel.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, joel.id, checkBody(6));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    watch.expectNone();
    expect(await snapshot(joel.id)).toEqual(before);
  });

  it('a payout retry on a BOOKING_FAILED case is refused with INVALID_STATUS_TRANSITION', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(failed.version));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Retry from a stale page', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(5));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Stale page on retry: a payout retry sending version 6 for a case already DISBURSED at version 7 is 409 and sends nothing', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const disbursed = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));
    expect(resultOf(disbursed)).toMatchObject({ status: 'DISBURSED', version: 7 });
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('a role refusal comes before a stale-version refusal', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);

    expectProblem(await postPayoutRetry(testApp, tokens.ella, maria.id, checkBody(1)), 403, 'ROLE_NOT_ALLOWED');
  });

  it('a stale-version refusal comes before the status refusal', async () => {
    const joel = await joelOfferAccepted(testApp, tokens);

    expectProblem(await postPayoutRetry(testApp, tokens.marco, joel.id, checkBody(5)), 409, 'CONCURRENT_UPDATE');
  });

  it('a stale-version refusal comes before the refusal that the cause cannot be retried', async () => {
    const maria = await mariaPending();
    payoutReturns((payout) => ({ ...payout, amount: '147000.01' }));
    await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    jest.restoreAllMocks();

    expectProblem(await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(5)), 409, 'CONCURRENT_UPDATE');
  });

  it('a payout retry for a case that does not exist is 404 and sends nothing to the payout service', async () => {
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, randomUUID(), checkBody(1));

    expectProblem(response, 404, 'NOT_FOUND');
    watch.expectNone();
  });

  it.each([
    ['no version', {}],
    ['a version of 0', { version: 0 }],
    ['a negative version', { version: -1 }],
    ['a fractional version', { version: 6.5 }],
    ['a version sent as a string', { version: '6' }],
    ['an unknown extra field', { version: 6, amount: '1.00' }],
  ])('a payout retry with %s is 422 and nothing is sent to the payout service', async (_label, body) => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, body);

    expectProblem(response, 422, 'VALIDATION_FAILED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });
});

// ===========================================================================
// loan-disbursement: Retrying a payout is idempotent
// ===========================================================================

describe('loan-disbursement: retrying a payout is idempotent', () => {
  it('Retry sent twice', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const key = randomUUID();
    const first = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key);
    expect(resultOf(first).status).toBe('DISBURSED');
    expect(first.headers[REPLAYED]).toBeUndefined();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const second = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key);

    expect(second.status).toBe(200);
    expect(second.headers[REPLAYED]).toBe('true');
    expect(second.body).toEqual(first.body);
    expect(payoutAttempts(attemptsOf(second))[0]?.disbursementReference).toMatch(PAYOUT_REFERENCE);
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    expect(await corePayouts(maria.id)).toHaveLength(1);
    expect(entryFor(await readCase(testApp, tokens.marco, maria.id), 'BOOKED', 'DISBURSED')).toHaveLength(1);
  });

  it('a replayed failed payout retry does not call the disbursement service and records no attempt', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    faults.setMode('disbursement', 'outage');
    const key = randomUUID();
    const first = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key);
    expect(resultOf(first).status).toBe('BOOKED');
    faults.setMode('disbursement', 'normal');
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const second = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key);

    expect(second.status).toBe(200);
    expect(second.headers[REPLAYED]).toBe('true');
    expect(second.body).toEqual(first.body);
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    expect(await corePayouts(maria.id)).toEqual([]);
  });

  it('Same retry key from another loan operations user', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const key = randomUUID();
    expect((await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key)).status).toBe(200);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.nina, maria.id, checkBody(6), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it.each([
    ['no Idempotency-Key header', null],
    ['an empty Idempotency-Key', ''],
    ['an Idempotency-Key that is not a UUID', 'not-a-uuid'],
    ['an Idempotency-Key that is a UUID with a suffix', `${randomUUID()}-x`],
  ])('Missing idempotency key on a retry: %s is 422 with a field error for Idempotency-Key, nothing is sent to the payout service and no attempt is recorded', async (_label, key) => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key);

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toContain('Idempotency-Key');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Same key used on another case', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const joel = await joelPending();
    const joelBooked = await bookedAfterPayoutOutage(joel);
    const key = randomUUID();
    expect((await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key)).status).toBe(200);
    const before = await snapshot(joel.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, joel.id, checkBody(joelBooked.version), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await snapshot(joel.id)).toEqual(before);
    expect(await storedCase(testApp, joel.id)).toMatchObject({ status: 'BOOKED', version: joelBooked.version });
  });

  it('the same payout retry key with another version is IDEMPOTENCY_KEY_REUSED and changes nothing', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    faults.setMode('disbursement', 'outage');
    const key = randomUUID();
    expect((await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key)).status).toBe(200);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(7), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it("the supervisor's check key reused for a payout retry is IDEMPOTENCY_KEY_REUSED and changes nothing", async () => {
    const maria = await mariaPending();
    const booked = await bookedAfterPayoutOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(booked.version), booked.checkKey);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Booking-retry key reused for a payout retry', async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    expect(failed.version).toBe(6);
    faults.setMode('disbursement', 'outage');
    const keyR = randomUUID();
    const retried = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6), keyR);
    expect(resultOf(retried)).toMatchObject({ status: 'BOOKED', version: 7 });
    faults.setMode('disbursement', 'normal');
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), keyR);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    expect(response.headers[REPLAYED]).toBeUndefined();
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    expect(await storedCase(testApp, maria.id)).toMatchObject({ status: 'BOOKED', version: 7 });
  });
});

// ===========================================================================
// loan-disbursement: Concurrent payout retries, and a payout retry racing a check or a booking retry
// ===========================================================================

describe('loan-disbursement: two payout retries from one version have one winner', () => {
  it('Two retries at the same time', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const barrier = await holdApplicationRow(owner, maria.id);
    let responses: Response[];
    try {
      const first = postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));
      const second = postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));
      await barrier.untilBlocked(2);
      await expectParkedOnTheRowLock();
      await barrier.release();
      responses = await Promise.all([first, second]);
    } finally {
      await barrier.release();
    }

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(resultOf(responses.find((response) => response.status === 200)!).status).toBe('DISBURSED');
    expectProblem(responses.find((response) => response.status === 409)!, 409, 'CONCURRENT_UPDATE');
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(entryFor(read, 'BOOKED', 'DISBURSED')).toHaveLength(1);
    expect(await corePayouts(maria.id)).toHaveLength(1);
  });

  it('Double-click on the payout retry sends one request: the same retry sent twice at once with one key disburses once', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const key = randomUUID();

    const [a, b] = await Promise.all([
      postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key),
      postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), key),
    ]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect([resultOf(a).status, resultOf(b).status]).toContain('DISBURSED');
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.status).toBe('DISBURSED');
    expect(entryFor(read, 'BOOKED', 'DISBURSED')).toHaveLength(1);
    expect((await attemptRows(maria.id, 'disburse')).filter((row) => row.outcome === 'succeeded')).toHaveLength(1);
    expect(await corePayouts(maria.id)).toHaveLength(1);
  });
});

describe("loan-disbursement: a payout retry racing the check's own payout disburses once", () => {
  it('The payout retry wins the race with the check', async () => {
    const maria = await mariaPending();
    const [checkPayout] = holdPayoutCalls(1);
    const checkKey = randomUUID();
    const retryKey = randomUUID();

    const check = postCheck(testApp, tokens.ella, maria.id, checkBody(5), checkKey);
    await untilReached(checkPayout!, check);
    const page = await readCase(testApp, tokens.marco, maria.id);
    expect(page).toMatchObject({ status: 'BOOKED', version: 6 });
    expect(payoutAttemptsOf(page)).toEqual([]);
    const retry = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), retryKey);
    expect(retry.status).toBe(200);
    expect(resultOf(retry).status).toBe('DISBURSED');
    checkPayout!.release();
    const checkResponse = await check;

    expect(checkResponse.status).toBe(200);
    expect(resultOf(checkResponse)).toMatchObject({ applicationId: maria.id, status: 'BOOKED', version: 6, payout: COMPLETED_BY_ANOTHER });
    expect(attemptsOf(checkResponse)).toHaveLength(1);
    expect(attemptsOf(checkResponse)[0]).toMatchObject({ kind: 'book', outcome: 'succeeded' });
    expect(attemptsOf(checkResponse)[0]!.accountNumber).toMatch(ACCOUNT_NUMBER);
    const payouts = await attemptRows(maria.id, 'disburse');
    expect(payouts).toHaveLength(1);
    expect(payouts[0]!.request_key).toBe(retryKey);
    expect(payouts.filter((row) => row.request_key === checkKey)).toEqual([]);
    const outcomeRows = await rows<{ request_key: string }>('SELECT request_key FROM booking_request_outcomes WHERE application_id = $1', [maria.id]);
    expect(outcomeRows.map((row) => row.request_key)).toEqual([checkKey]);
    const disbursements = await corePayouts(maria.id);
    expect(disbursements).toHaveLength(1);
    expect(disbursements[0]!.idempotency_key).toBe((await storedBookingKeys(maria.id)).disbursement_key);
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read).toMatchObject({ status: 'DISBURSED', version: 7 });
    const entries = entryFor(read, 'BOOKED', 'DISBURSED');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: MARCO });
    await expectNotListed(maria.id);
  });

  it('Replaying a check whose payout lost the race', async () => {
    const maria = await mariaPending();
    const [checkPayout] = holdPayoutCalls(1);
    const checkKey = randomUUID();
    const check = postCheck(testApp, tokens.ella, maria.id, checkBody(5), checkKey);
    await untilReached(checkPayout!, check);
    const retryKey = randomUUID();
    expect((await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), retryKey)).status).toBe(200);
    checkPayout!.release();
    const original = await check;
    expect(resultOf(original).payout).toBe(COMPLETED_BY_ANOTHER);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const replay = await postCheck(testApp, tokens.ella, maria.id, checkBody(5), checkKey);

    expect(replay.status).toBe(200);
    expect(replay.headers[REPLAYED]).toBe('true');
    expect(replay.body).toEqual(original.body);
    expect(resultOf(replay)).toMatchObject({ status: 'BOOKED', version: 6, payout: COMPLETED_BY_ANOTHER });
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    expect(await storedCase(testApp, maria.id)).toMatchObject({ status: 'DISBURSED', version: 7 });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(entryFor(read, 'BOOKED', 'DISBURSED')).toHaveLength(1);
    expect(payoutAttemptsOf(read)).toHaveLength(1);
    expect(await corePayouts(maria.id)).toHaveLength(1);
    await expectNotListed(maria.id);
  });

  it("The check's payout wins the race with a payout retry", async () => {
    const maria = await mariaPending();
    const [checkPayout, retryPayout] = holdPayoutCalls(2);
    const checkKey = randomUUID();
    const retryKey = randomUUID();

    const check = postCheck(testApp, tokens.ella, maria.id, checkBody(5), checkKey);
    await untilReached(checkPayout!, check);
    const retry = postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), retryKey);
    await untilReached(retryPayout!, retry);
    checkPayout!.release();
    const checkResponse = await check;
    retryPayout!.release();
    const retryResponse = await retry;

    expect(checkResponse.status).toBe(200);
    expect(resultOf(checkResponse)).toMatchObject({ status: 'DISBURSED', version: 7 });
    expectProblem(retryResponse, 409, 'CONCURRENT_UPDATE');
    expect((await attemptRows(maria.id, 'disburse')).filter((row) => row.request_key === retryKey)).toEqual([]);
    const disbursements = await corePayouts(maria.id);
    expect(disbursements).toHaveLength(1);
    expect(disbursements[0]!.idempotency_key).toBe((await storedBookingKeys(maria.id)).disbursement_key);
    const read = await readCase(testApp, tokens.marco, maria.id);
    const entries = entryFor(read, 'BOOKED', 'DISBURSED');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: ELLA });
  });

  it("A booking retry's payout loses the race", async () => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    expect(failed.version).toBe(6);
    const [retryPayout] = holdPayoutCalls(1);
    const retryKey = randomUUID();

    const bookingRetry = postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6), retryKey);
    await untilReached(retryPayout!, bookingRetry);
    expect(await storedCase(testApp, maria.id)).toMatchObject({ status: 'BOOKED', version: 7 });
    const ninaResponse = await postPayoutRetry(testApp, tokens.nina, maria.id, checkBody(7));
    expect(ninaResponse.status).toBe(200);
    expect(resultOf(ninaResponse).status).toBe('DISBURSED');
    retryPayout!.release();
    const first = await bookingRetry;

    const read = await readCase(testApp, tokens.nina, maria.id);
    expect(read).toMatchObject({ status: 'DISBURSED', version: 8 });
    const entries = entryFor(read, 'BOOKED', 'DISBURSED');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: NINA });
    expect(await corePayouts(maria.id)).toHaveLength(1);
    expect(first.status).toBe(200);
    expect(resultOf(first)).toMatchObject({ status: 'BOOKED', version: 7, payout: COMPLETED_BY_ANOTHER });
    expect(attemptsOf(first)).toHaveLength(1);
    expect(attemptsOf(first)[0]).toMatchObject({ kind: 'book', outcome: 'succeeded' });
    expect((await attemptRows(maria.id, 'disburse')).filter((row) => row.request_key === retryKey)).toEqual([]);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const replay = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(6), retryKey);

    expect(replay.status).toBe(200);
    expect(replay.headers[REPLAYED]).toBe('true');
    expect(replay.body).toEqual(first.body);
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it("The check's own payout fails after the case was disbursed meanwhile", async () => {
    const maria = await mariaPending();
    const [checkPayout] = holdPayoutCalls(1);
    const checkKey = randomUUID();
    const retryKey = randomUUID();

    const check = postCheck(testApp, tokens.ella, maria.id, checkBody(5), checkKey);
    await untilReached(checkPayout!, check);
    const retry = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6), retryKey);
    expect(resultOf(retry)).toMatchObject({ status: 'DISBURSED', version: 7 });
    checkPayout!.release(new ServiceUnavailableError('disbursement', 'timeout'));
    const checkResponse = await check;

    expect(checkResponse.status).toBe(200);
    expect(resultOf(checkResponse)).toMatchObject({ status: 'BOOKED', version: 6, payout: COMPLETED_BY_ANOTHER });
    expect(attemptsOf(checkResponse)).toHaveLength(1);
    expect(attemptsOf(checkResponse)[0]).toMatchObject({ kind: 'book', outcome: 'succeeded' });
    const payouts = await attemptRows(maria.id, 'disburse');
    expect(payouts).toHaveLength(1);
    expect(payouts[0]!.request_key).toBe(retryKey);
    expect(await storedCase(testApp, maria.id)).toMatchObject({ status: 'DISBURSED', version: 7 });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(entryFor(read, 'BOOKED', 'DISBURSED')).toHaveLength(1);
    expect(await corePayouts(maria.id)).toHaveLength(1);
    await expectNotListed(maria.id);
  });
});

// ===========================================================================
// loan-disbursement: A disbursed case cannot be disbursed again
// ===========================================================================

describe('loan-disbursement: a disbursed case cannot be disbursed again', () => {
  it('Payout retry on a disbursed case', async () => {
    const maria = await mariaPending();
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(resultOf(checked)).toMatchObject({ status: 'DISBURSED', version: 7 });
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(7));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    expect(await corePayouts(maria.id)).toHaveLength(1);
    expect(entryFor(await readCase(testApp, tokens.marco, maria.id), 'BOOKED', 'DISBURSED')).toHaveLength(1);
  });

  it('Other moves out of DISBURSED', async () => {
    const joel = await joelPending();
    const checked = await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version));
    expect(resultOf(checked)).toMatchObject({ status: 'DISBURSED', version: 9 });
    const before = await snapshot(joel.id);
    const bookings = await rows('SELECT id FROM bookings WHERE application_id = $1', [joel.id]);
    const watch = watchServices();

    const submit = await postBooking(testApp, tokens.marco, joel.id, bookingBody(9, DESTINATION_F2));
    const bookingRetry = await postBookingRetry(testApp, tokens.marco, joel.id, checkBody(9));
    const check = await postCheck(testApp, tokens.ella, joel.id, checkBody(9));

    expectProblem(submit, 409, 'INVALID_STATUS_TRANSITION');
    expectProblem(bookingRetry, 409, 'INVALID_STATUS_TRANSITION');
    expectProblem(check, 409, 'INVALID_STATUS_TRANSITION');
    watch.expectNone();
    expect(await snapshot(joel.id)).toEqual(before);
    expect(await rows('SELECT id FROM bookings WHERE application_id = $1', [joel.id])).toEqual(bookings);
    expect(await storedCase(testApp, joel.id)).toMatchObject({ status: 'DISBURSED', version: 9 });
    expect(await corePayouts(joel.id)).toHaveLength(1);
  });
});

// ===========================================================================
// loan-disbursement: A payout the disbursement service refuses leaves the case booked with no retry
// ===========================================================================

describe('loan-disbursement: a payout the disbursement service refuses leaves the case booked with no retry', () => {
  it('Retrying a refused payout', async () => {
    const maria = await mariaPending();
    const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
    jest.spyOn(service, 'disburse').mockRejectedValue(new ServiceRejectedError('disbursement', 'ALREADY_DISBURSED'));
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(resultOf(checked)).toMatchObject({ status: 'BOOKED', version: 6 });
    expect(payoutAttempts(attemptsOf(checked))[0]).toMatchObject({ outcome: 'rejected', rejectionCode: 'ALREADY_DISBURSED' });
    const before = await snapshot(maria.id);
    (service.disburse as jest.Mock).mockClear();

    const response = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(6));

    const problem = expectProblem(response, 409, 'RETRY_NOT_AVAILABLE');
    expect(problem.detail).toContain('"rejected"');
    expect(problem.detail).toContain(ESCALATE);
    expect(service.disburse).not.toHaveBeenCalled();
    expect(await snapshot(maria.id)).toEqual(before);
    await expectListed(maria.id, NOT_YET_DISBURSED, 'rejected (ALREADY_DISBURSED)');
    expect((await marcoFlags(maria.id)).retryDisbursement).toBe(false);
  });
});

// ===========================================================================
// role-access: Every role against every endpoint, the two retry rows
// ===========================================================================

describe('role-access: the booking retry and the payout retry', () => {
  const EVERY_ROLE = [
    ['Paolo Tan (loan officer)', 'paolo', 403],
    ['Rina Aquino (approver)', 'rina', 403],
    ['Ben Castro (approver)', 'ben', 403],
    ['Marco Bautista (loan operations)', 'marco', 200],
    ['Nina Cruz (loan operations)', 'nina', 200],
    ['Ella Reyes (loan operations supervisor)', 'ella', 403],
    ['Lito Ramos (loan operations supervisor)', 'lito', 403],
    ['Leo Santiago (tenant administrator, admin console)', 'leo', 403],
  ] as const;

  it.each(EVERY_ROLE)('Every role against every endpoint, POST /booking/retry: %s gets %s', async (_label, who, expected) => {
    const maria = await mariaPending();
    const failed = await failedByOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postBookingRetry(testApp, tokens[who], maria.id, checkBody(failed.version));

    expect(response.status).toBe(expected);
    if (expected === 403) {
      expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
      watch.expectNone();
      expect(await snapshot(maria.id)).toEqual(before);
    } else {
      expect(resultOf(response).applicationId).toBe(maria.id);
      expect(bookAttempts(attemptsOf(response))[0]?.outcome).toBe('succeeded');
    }
  });

  it.each(EVERY_ROLE)('Every role against every endpoint, POST /disbursement/retry: %s gets %s', async (_label, who, expected) => {
    const maria = await mariaPending();
    const booked = await bookedAfterPayoutOutage(maria);
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postPayoutRetry(testApp, tokens[who], maria.id, checkBody(booked.version));

    expect(response.status).toBe(expected);
    if (expected === 403) {
      expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
      watch.expectNone();
      expect(await snapshot(maria.id)).toEqual(before);
    } else {
      expect(resultOf(response)).toMatchObject({ applicationId: maria.id, status: 'DISBURSED' });
    }
  });

  it.each(['/booking/retry', '/disbursement/retry'])('a request with no session to POST %s is 401 and sends nothing to a service', async (suffix) => {
    const maria = await mariaPending();
    await failedByOutage(maria);
    const watch = watchServices();

    const response = await testApp
      .http()
      .post(apiPath(`/applications/${maria.id}${suffix}`))
      .set('Idempotency-Key', randomUUID())
      .send(checkBody(6));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    watch.expectNone();
  });
});
