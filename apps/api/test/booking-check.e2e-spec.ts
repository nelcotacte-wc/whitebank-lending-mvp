import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import {
  type ApplicationDetail,
  type BookingActionResult,
  type BookingAttemptView,
  IDEMPOTENT_REPLAYED_HEADER,
  Role,
  scheduleMismatchField,
} from '@whitebank-lending-mvp/core';
import {
  CORE_BANKING_PORT,
  type CoreBankingPort,
  DISBURSEMENT_PORT,
  type Disbursement,
  type DisbursementPort,
  type LoanAccount,
  ServiceRejectedError,
} from '@whitebank-lending-mvp/contracts';
import type { DataSource } from 'typeorm';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { resetApplications } from './support/applications';
import {
  type BookingTokens,
  bookingBody,
  checkBody,
  coreSimRows,
  DESTINATION_F1,
  DESTINATION_F2,
  holdApplicationRow,
  joelOfferAccepted,
  mariaOfferAccepted,
  postBooking,
  postCheck,
  readCase,
  signInEveryoneWithFixtures,
  storedBookings,
  storedCase,
} from './support/booking-support';
import { setClockTo } from './support/core-sim';
import { apiPath } from './support/api-paths';
import { expectProblem, invalidFields } from './support/problem';
import { bearer, setUserRole } from './support/tokens';
import { createTestApp, ownerConnection, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';
import { FIXTURE_STAFF } from './support/staff-fixtures';

/**
 * Task 5.4: the check half of loan-booking (AIM-7), the payout under the check (AIM-8, loan-disbursement), the
 * "F1 booked and disbursed" Scenario of application-lifecycle, and the check rows of role-access, through the
 * HTTP API and the simulated core banking and disbursement services. Together with the group 4 leftovers
 * ("Submit key reused for a check", "Loan operations cannot check a booking").
 *
 * Test doubles: a Scenario that names one wraps the port the API itself uses (jest.spyOn on the adapter): it calls
 * the real simulated service and changes what comes back, or refuses. Faults are set through SimulatedServiceFaults,
 * the existing test hook. The service timeout is 2 seconds, as the timeout Scenarios state. The two "at the same
 * time" Scenarios park both requests on a row lock held by the owner login after their pre-checks and the core call,
 * so the transaction's guard decides, not the pre-check.
 */
const SERVICE_TIMEOUT_MS = 2000;
const REPLAYED = IDEMPOTENT_REPLAYED_HEADER.toLowerCase();
const ACCOUNT_NUMBER = /^SIM-LA-\d{6}$/;
const PAYOUT_REFERENCE = /^SIM-DB-\d{6}$/;
const NO_PERSON = /Marco|Bautista|Ella|Reyes|Nina|Cruz|Lito|Ramos|Maria|Santos|Joel/;
const SELF_CHECK_DETAIL = 'You prepared this booking; a different user must check it.';
const SUPERVISOR_LABEL = 'Loan operations supervisor';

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
// Set-up: a booking submitted by Marco Bautista, waiting for a check
// ---------------------------------------------------------------------------

interface Pending {
  readonly id: string;
  readonly version: number;
  readonly destination: string;
  readonly offer: NonNullable<ApplicationDetail['offer']>;
}

/** Maria Santos (F1) OFFER_ACCEPTED, then submitted by Marco: BOOKING_PENDING_CHECK at version 5. */
async function mariaPending(): Promise<Pending> {
  const accepted = await mariaOfferAccepted(testApp, tokens);
  return submitted(accepted, DESTINATION_F1);
}

/** Joel Reyes (F2) OFFER_ACCEPTED, then submitted by Marco: BOOKING_PENDING_CHECK at version 7. */
async function joelPending(): Promise<Pending> {
  const accepted = await joelOfferAccepted(testApp, tokens);
  return submitted(accepted, DESTINATION_F2);
}

async function submitted(accepted: ApplicationDetail, destination: string): Promise<Pending> {
  const response = await postBooking(testApp, tokens.marco, accepted.id, bookingBody(accepted.version, destination));
  expect(response.status).toBe(200);
  const result = response.body as BookingActionResult;
  expect(result.status).toBe('BOOKING_PENDING_CHECK');
  return { id: accepted.id, version: result.version, destination, offer: accepted.offer! };
}

// ---------------------------------------------------------------------------
// Reading and asserting
// ---------------------------------------------------------------------------

type Entry = ApplicationDetail['history'][number];

const resultOf = (response: { body: unknown }): BookingActionResult => response.body as BookingActionResult;
const attemptsOf = (response: { body: unknown }): readonly BookingAttemptView[] => resultOf(response).outcome as readonly BookingAttemptView[];
const bookAttempt = (attempts: readonly BookingAttemptView[]): BookingAttemptView | undefined => attempts.find((attempt) => attempt.kind === 'book');
const payoutAttempts = (attempts: readonly BookingAttemptView[]): BookingAttemptView[] => attempts.filter((attempt) => attempt.kind === 'disburse');

const entryFor = (detail: ApplicationDetail, from: string, to: string): Entry[] =>
  detail.history.filter((entry) => entry.fromStatus === from && entry.toStatus === to);

/** The history entries after the acceptance, oldest first. */
function afterAcceptance(detail: ApplicationDetail): Entry[] {
  const oldestFirst = [...detail.history].reverse();
  const accepted = oldestFirst.findIndex((entry) => entry.toStatus === 'OFFER_ACCEPTED');
  return oldestFirst.slice(accepted + 1);
}

const ELLA = { displayName: 'Ella Reyes', roleLabel: SUPERVISOR_LABEL, kind: 'staff' };

/** A snapshot of everything a refused or replayed check must leave alone. */
async function snapshot(id: string): Promise<unknown> {
  return {
    case: await storedCase(testApp, id),
    checks: await rows('SELECT checker_id, idempotency_key FROM booking_checks WHERE application_id = $1 ORDER BY created_at', [id]),
    attempts: await rows('SELECT sequence, kind, outcome, request_key FROM booking_attempts WHERE application_id = $1 ORDER BY sequence', [id]),
    outcomes: await rows('SELECT request_key FROM booking_request_outcomes WHERE application_id = $1', [id]),
  };
}

async function rows<T = Record<string, unknown>>(sql: string, parameters: unknown[] = []): Promise<T[]> {
  return owner.query(sql, parameters);
}

interface CoreAccountRow {
  account_number: string;
  idempotency_key: string;
  principal: string;
  tenor_months: number;
  interest: string;
  total_of_payments: string;
  processing_fee: string;
}

/** The accounts the simulated core holds for one application, read as the owner. */
const coreAccounts = (id: string): Promise<CoreAccountRow[]> =>
  rows<CoreAccountRow>(
    'SELECT account_number, idempotency_key, principal, tenor_months, interest, total_of_payments, processing_fee FROM core_sim.loan_accounts WHERE external_reference = $1',
    [id],
  );

/** The instalments of one account, in order, as the core holds them. */
const coreSchedule = async (accountNumber: string): Promise<string[]> =>
  (
    await rows<{ instalment: string }>(
      `SELECT s.instalment FROM core_sim.schedule_lines s JOIN core_sim.loan_accounts a ON a.id = s.loan_account_id
        WHERE a.account_number = $1 ORDER BY s.instalment_number`,
      [accountNumber],
    )
  ).map((row) => row.instalment);

interface CorePayoutRow {
  reference: string;
  idempotency_key: string;
  amount: string;
  destination_account: string;
  account_number: string;
}

/** The payouts the simulated disbursement service holds for one application's account. */
const corePayouts = (id: string): Promise<CorePayoutRow[]> =>
  rows<CorePayoutRow>(
    `SELECT d.reference, d.idempotency_key, d.amount, d.destination_account, a.account_number
       FROM core_sim.disbursements d JOIN core_sim.loan_accounts a ON a.id = d.loan_account_id WHERE a.external_reference = $1`,
    [id],
  );

const centavos = (value: string): bigint => BigInt(value.replace('.', ''));

function shift(value: string, deltaCentavos: bigint): string {
  const digits = (centavos(value) + deltaCentavos).toString().padStart(3, '0');
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** Spies on every call to the simulated core and the payout service; the check's "received no request" is `expectNone`. */
function watchServices(): { expectNone: () => void; createCalls: () => jest.SpyInstance; disburseCalls: () => jest.SpyInstance } {
  const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
  const payout = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
  const create = jest.spyOn(core, 'createLoanAccount');
  const spies = [create, jest.spyOn(core, 'quote'), jest.spyOn(core, 'findLoanAccount'), jest.spyOn(payout, 'disburse')];
  const disburse = spies[3]!;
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

/** A test double of the disbursement adapter that parks the payout call until `release`; `reached` settles once the call has arrived. The real service pays after the release. */
function holdPayout(): { reached: Promise<void>; release: () => void } {
  const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
  const original = service.disburse.bind(service);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let arrive!: () => void;
  const reached = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  jest.spyOn(service, 'disburse').mockImplementation(async (request, options) => {
    arrive();
    await gate;
    return original(request, options);
  });
  return { reached, release };
}

/** A check and the time it took, in milliseconds of real time. */
async function timed<T>(call: Promise<T>): Promise<{ response: T; elapsedMs: number }> {
  const started = Date.now();
  const response = await call;
  return { response, elapsedMs: Date.now() - started };
}

function expectAboutTwoSeconds(elapsedMs: number): void {
  expect(elapsedMs).toBeGreaterThanOrEqual(SERVICE_TIMEOUT_MS - 100);
  expect(elapsedMs).toBeLessThan(SERVICE_TIMEOUT_MS * 3);
}

// ===========================================================================
// loan-booking: The supervisor's check books the loan in the simulated core
// ===========================================================================

describe("loan-booking: the supervisor's check books the loan in the simulated core", () => {
  it("F1, Ella checks and books Maria Santos's loan", async () => {
    const maria = await mariaPending();
    expect(maria.version).toBe(5);

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(5));

    expect(response.status).toBe(200);
    const booked = bookAttempt(attemptsOf(response));
    expect(booked).toMatchObject({ kind: 'book', outcome: 'succeeded' });
    expect(booked?.accountNumber).toMatch(ACCOUNT_NUMBER);
    const accountNumber = booked!.accountNumber!;

    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.booking).toMatchObject({ maker: { displayName: 'Marco Bautista' }, checker: { displayName: 'Ella Reyes' } });
    expect(read.booking?.attempts.find((attempt) => attempt.kind === 'book')?.accountNumber).toBe(accountNumber);
    const entries = entryFor(read, 'BOOKING_PENDING_CHECK', 'BOOKED');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actor: ELLA,
      reason: `Checked and booked. Loan account ${accountNumber} (Simulated core banking).`,
    });

    const accounts = await coreAccounts(maria.id);
    expect(accounts).toHaveLength(1);
    const [account] = accounts;
    const [booking] = await storedBookings(testApp, maria.id);
    expect(account).toMatchObject({
      account_number: accountNumber,
      principal: '150000.00',
      tenor_months: 24,
      interest: '43200.00',
      total_of_payments: '193200.00',
      processing_fee: '3000.00',
      idempotency_key: booking?.booking_key,
    });
    const schedule = await coreSchedule(accountNumber);
    expect(schedule).toHaveLength(24);
    expect(new Set(schedule)).toEqual(new Set(['8050.00']));
    expect(schedule.reduce((total, line) => total + centavos(line), BigInt(0))).toBe(centavos('193200.00'));
  });

  it("F1, Ella checks and books Maria Santos's loan: a following read shows the loan account number labelled Simulated core banking", async () => {
    const maria = await mariaPending();
    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(5));
    const accountNumber = bookAttempt(attemptsOf(response))?.accountNumber;

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.loanAccount).toMatchObject({ status: 'available', account: { accountNumber, provider: 'Simulated core banking', simulated: true } });
  });

  it("F2, Ella checks and books Joel Reyes's loan", async () => {
    const joel = await joelPending();

    const response = await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version));

    expect(response.status).toBe(200);
    const accountNumber = bookAttempt(attemptsOf(response))?.accountNumber;
    expect(accountNumber).toMatch(ACCOUNT_NUMBER);
    const read = await readCase(testApp, tokens.marco, joel.id);
    const entries = entryFor(read, 'BOOKING_PENDING_CHECK', 'BOOKED');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.actor).toMatchObject(ELLA);
    expect(entries[0]?.reason).toContain(accountNumber);

    const [account] = await coreAccounts(joel.id);
    expect(account).toMatchObject({
      account_number: accountNumber,
      principal: '120000.00',
      tenor_months: 36,
      interest: '69120.00',
      total_of_payments: '189120.00',
      processing_fee: '2400.00',
    });
    const schedule = await coreSchedule(accountNumber!);
    expect(schedule).toHaveLength(36);
    expect(schedule.slice(0, 35).every((line) => line === '5253.33')).toBe(true);
    expect(schedule[35]).toBe('5253.45');
    expect(schedule.reduce((total, line) => total + centavos(line), BigInt(0))).toBe(centavos('189120.00'));
  });

  it('The case stays BOOKED when the payout cannot follow', async () => {
    const maria = await mariaPending();
    faults.setMode('disbursement', 'outage');

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKED');
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.status).toBe('BOOKED');
    expect(bookAttempt(read.booking?.attempts ?? [])?.accountNumber).toMatch(ACCOUNT_NUMBER);
  });

  it('The case stays BOOKED when the payout cannot follow: a following read shows its loan account number with the Simulated label', async () => {
    const maria = await mariaPending();
    faults.setMode('disbursement', 'outage');
    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    const accountNumber = bookAttempt(attemptsOf(response))?.accountNumber;

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.loanAccount).toMatchObject({ status: 'available', account: { accountNumber, provider: 'Simulated core banking', simulated: true } });
  });
});

// ===========================================================================
// loan-booking: The maker can never check their own booking
// ===========================================================================

describe('loan-booking: the maker can never check their own booking', () => {
  async function marcoPromoted(): Promise<string> {
    await setUserRole(testApp, SEED_IDS.staff.marcoBautista, Role.LoanOperationsSupervisor);
    testApp.clock.advanceSeconds(61);
    return (await signIn(testApp, STAFF.marco.email, STAFF.marco.console)).accessToken;
  }

  it('Marco, promoted to supervisor, tries to check his own booking', async () => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const coreBefore = await coreSimRows(testApp);
    const watch = watchServices();
    const marcoAsSupervisor = await marcoPromoted();

    const response = await postCheck(testApp, marcoAsSupervisor, maria.id, checkBody(5));

    const problem = expectProblem(response, 403, 'SELF_CHECK_NOT_ALLOWED');
    expect(problem.title).toBe("You can't check your own booking");
    expect(problem.detail).toBe(SELF_CHECK_DETAIL);
    watch.expectNone();
    expect(await coreAccounts(maria.id)).toEqual([]);
    expect(await coreSimRows(testApp)).toEqual(coreBefore);
    expect(await snapshot(maria.id)).toEqual(before);
    expect(before).toMatchObject({ case: { status: 'BOOKING_PENDING_CHECK', version: 5 }, checks: [] });
  });

  it('a promoted maker who sends a stale version gets CONCURRENT_UPDATE first, as the order of refusals states', async () => {
    const maria = await mariaPending();
    const marcoAsSupervisor = await marcoPromoted();

    const response = await postCheck(testApp, marcoAsSupervisor, maria.id, checkBody(4));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
  });

  it('a promoted maker is refused with SELF_CHECK_NOT_ALLOWED whatever the idempotency key, and the refusal stores no check', async () => {
    const maria = await mariaPending();
    const marcoAsSupervisor = await marcoPromoted();
    const key = randomUUID();

    const first = await postCheck(testApp, marcoAsSupervisor, maria.id, checkBody(5), key);
    const again = await postCheck(testApp, marcoAsSupervisor, maria.id, checkBody(5), key);

    expectProblem(first, 403, 'SELF_CHECK_NOT_ALLOWED');
    expectProblem(again, 403, 'SELF_CHECK_NOT_ALLOWED');
    expect(await rows('SELECT 1 FROM booking_checks WHERE application_id = $1', [maria.id])).toEqual([]);
  });

  it('another supervisor can still check a booking Marco prepared after Marco is promoted', async () => {
    const maria = await mariaPending();
    await marcoPromoted();

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(5));

    expect(response.status).toBe(200);
    expect(bookAttempt(attemptsOf(response))?.outcome).toBe('succeeded');
  });
});

// ===========================================================================
// loan-booking: Only a loan operations supervisor checks, from BOOKING_PENDING_CHECK, on the current version
// ===========================================================================

describe('loan-booking: only a loan operations supervisor checks, from BOOKING_PENDING_CHECK, on the current version', () => {
  it('Loan operations tries to check', async () => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.marco, maria.id, checkBody(5));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it.each([
    ['Paolo Tan (loan officer)', 'paolo'],
    ['Rina Aquino (approver)', 'rina'],
  ] as const)('Loan officer or approver tries to check: %s is 403 ROLE_NOT_ALLOWED and the core receives no request', async (_label, who) => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens[who], maria.id, checkBody(5));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Checking a case that was not submitted for booking', async () => {
    const accepted = await mariaOfferAccepted(testApp, tokens);
    expect(accepted).toMatchObject({ status: 'OFFER_ACCEPTED', version: 4 });
    const before = await snapshot(accepted.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.ella, accepted.id, checkBody(4));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    watch.expectNone();
    expect(await snapshot(accepted.id)).toEqual(before);
  });

  it('Checking a case again after it was booked', async () => {
    const maria = await mariaPending();
    faults.setMode('disbursement', 'outage');
    const first = await postCheck(testApp, tokens.ella, maria.id, checkBody(5));
    expect(resultOf(first)).toMatchObject({ status: 'BOOKED', version: 6 });
    const before = await snapshot(maria.id);
    const historyBefore = (await readCase(testApp, tokens.ella, maria.id)).history;
    const coreBefore = await coreSimRows(testApp);

    const second = await postCheck(testApp, tokens.ella, maria.id, checkBody(6));

    expectProblem(second, 409, 'INVALID_STATUS_TRANSITION');
    expect(await coreAccounts(maria.id)).toHaveLength(1);
    expect(await coreSimRows(testApp)).toEqual(coreBefore);
    expect(await snapshot(maria.id)).toEqual(before);
    expect(before).toMatchObject({ case: { status: 'BOOKED', version: 6 } });
    expect(await rows('SELECT 1 FROM booking_checks WHERE application_id = $1', [maria.id])).toHaveLength(1);
    expect((await readCase(testApp, tokens.ella, maria.id)).history).toEqual(historyBefore);
  });

  it('Check from a stale page: the old version 4 while the current version is 5', async () => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(4));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('a version ahead of the current one is refused with CONCURRENT_UPDATE and the core receives no request', async () => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(6));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it.each([
    ['no version', {}],
    ['a version of 0', { version: 0 }],
    ['a negative version', { version: -1 }],
    ['a fractional version', { version: 5.5 }],
    ['a version sent as a string', { version: '5' }],
  ])('a check with %s is 422 with a field error for version, and nothing is sent to the core', async (_label, body) => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.ella, maria.id, body);

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toContain('version');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('no session is 401 and nothing is sent to the core', async () => {
    const maria = await mariaPending();
    const watch = watchServices();

    const response = await testApp
      .http()
      .post(apiPath(`/applications/${maria.id}/booking/check`))
      .set('Idempotency-Key', randomUUID())
      .send(checkBody(5));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    watch.expectNone();
  });
});

// ===========================================================================
// loan-booking: The booked account is compared with the accepted offer
// ===========================================================================

describe('loan-booking: the booked account is compared with the accepted offer', () => {
  it('Core returns a different interest', async () => {
    const maria = await mariaPending();
    coreReturns((account) => ({ ...account, interest: '43200.01' }));
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    const latest = attemptsOf(response).at(-1);
    expect(latest).toMatchObject({ kind: 'book', outcome: 'mismatch', mismatchFields: ['interest'] });
    expect(latest?.accountNumber).toMatch(ACCOUNT_NUMBER);
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.booking?.attempts.at(-1)).toMatchObject({ outcome: 'mismatch', mismatchFields: ['interest'], accountNumber: latest?.accountNumber });
    expect(read.history[0]).toMatchObject({
      fromStatus: 'BOOKING_PENDING_CHECK',
      toStatus: 'BOOKING_FAILED',
      actor: ELLA,
      reason: `The booked account doesn't match the accepted offer (interest). Account ${latest?.accountNumber}.`,
    });
    expect(read.history.some((entry) => entry.toStatus === 'BOOKED')).toBe(false);
    expect(watch.disburseCalls()).not.toHaveBeenCalled();
    expect(read.booking?.attempts.some((attempt) => attempt.kind === 'disburse')).toBe(false);
  });

  it('F2, a different last instalment is a mismatch', async () => {
    const joel = await joelPending();
    coreReturns((account) => ({
      ...account,
      schedule: account.schedule.map((line) => (line.instalmentNumber === 36 ? { ...line, instalment: '5253.46' } : line)),
    }));

    const response = await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(response).at(-1)).toMatchObject({ outcome: 'mismatch', mismatchFields: [scheduleMismatchField(36, 'instalment')] });
    expect((await readCase(testApp, tokens.marco, joel.id)).status).toBe('BOOKING_FAILED');
  });

  it('A different principal part on one line is a mismatch', async () => {
    const maria = await mariaPending();
    coreReturns((account) => ({
      ...account,
      schedule: account.schedule.map((line) =>
        line.instalmentNumber === 12
          ? { ...line, principalPart: shift(line.principalPart, BigInt(1)), interestPart: shift(line.interestPart, BigInt(-1)) }
          : line,
      ),
    }));

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    const fields = attemptsOf(response).at(-1)?.mismatchFields ?? [];
    expect(attemptsOf(response).at(-1)?.outcome).toBe('mismatch');
    expect([...fields].sort()).toEqual([scheduleMismatchField(12, 'interestPart'), scheduleMismatchField(12, 'principalPart')].sort());
  });

  it('Booking on a later day than the quote still agrees', async () => {
    const maria = await mariaPending();
    const clock = testApp.clock;
    const today = clock.now().toISOString();
    try {
      setClockTo(clock, '2026-12-01T02:00:00Z');
      clock.advanceSeconds(61);
      const ella = (await signIn(testApp, STAFF.ella.email, STAFF.ella.console)).accessToken;

      const response = await postCheck(testApp, ella, maria.id, checkBody(maria.version));

      expect(response.status).toBe(200);
      const read = await readCase(testApp, ella, maria.id);
      expect(read.history.some((entry) => entry.toStatus === 'BOOKING_FAILED')).toBe(false);
      expect(entryFor(read, 'BOOKING_PENDING_CHECK', 'BOOKED')).toHaveLength(1);
      const [dates] = await rows<{ value_date: string; maturity_date: string }>(
        'SELECT value_date::text AS value_date, maturity_date::text AS maturity_date FROM core_sim.loan_accounts WHERE external_reference = $1',
        [maria.id],
      );
      expect(dates?.value_date).toBe('2026-12-01');
      expect(dates?.value_date).not.toBe(maria.offer.valueDate);
      expect(dates?.maturity_date).not.toBe(maria.offer.maturityDate);
    } finally {
      setClockTo(clock, today);
    }
  });

  it('Amounts compared by value: an interest written "43200.0" agrees', async () => {
    const maria = await mariaPending();
    coreReturns((account) => ({ ...account, interest: '43200.0' }));

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(response.status).toBe(200);
    expect(bookAttempt(attemptsOf(response))).toMatchObject({ outcome: 'succeeded' });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(entryFor(read, 'BOOKING_PENDING_CHECK', 'BOOKED')).toHaveLength(1);
    expect(read.history.some((entry) => entry.toStatus === 'BOOKING_FAILED')).toBe(false);
  });

  it.each([
    ['a principal one centavo higher', (account: LoanAccount) => ({ ...account, principal: shift(account.principal, BigInt(1)) }), 'principal'],
    ['a total of payments one centavo lower', (account: LoanAccount) => ({ ...account, totalOfPayments: shift(account.totalOfPayments, BigInt(-1)) }), 'totalOfPayments'],
    ['a processing fee one centavo higher', (account: LoanAccount) => ({ ...account, processingFee: shift(account.processingFee, BigInt(1)) }), 'processingFee'],
    ['a tenor of 23 months', (account: LoanAccount) => ({ ...account, tenorMonths: 23 }), 'tenorMonths'],
  ])('a core account with %s is a mismatch, never booked', async (_label, change, field) => {
    const maria = await mariaPending();
    coreReturns(change);

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(response).at(-1)).toMatchObject({ outcome: 'mismatch', mismatchFields: [field] });
  });

  it('a core account with one instalment fewer is a mismatch on the instalment count', async () => {
    const maria = await mariaPending();
    coreReturns((account) => ({ ...account, schedule: account.schedule.slice(0, -1) }));

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(response).at(-1)?.outcome).toBe('mismatch');
    expect(attemptsOf(response).at(-1)?.mismatchFields).toContain('instalmentCount');
  });
});

// ===========================================================================
// loan-booking: A failed booking moves the case to BOOKING_FAILED with a stored cause
// ===========================================================================

describe('loan-booking: a failed booking moves the case to BOOKING_FAILED with a stored cause', () => {
  it('Core banking in outage', async () => {
    const maria = await mariaPending();
    faults.setMode('core_banking', 'outage');

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.booking?.checker).toMatchObject({ displayName: 'Ella Reyes' });
    expect(read.booking?.attempts).toHaveLength(1);
    expect(read.booking?.attempts[0]).toMatchObject({ kind: 'book', outcome: 'unavailable', unavailableCause: 'outage' });
    expect(read.history[0]).toMatchObject({
      fromStatus: 'BOOKING_PENDING_CHECK',
      toStatus: 'BOOKING_FAILED',
      actor: ELLA,
      reason: 'Core banking (simulated) is unavailable (outage); no account was created.',
    });
    expect(await coreAccounts(maria.id)).toEqual([]);
  });

  it('Core banking in timeout', async () => {
    const maria = await mariaPending();
    faults.setMode('core_banking', 'timeout');

    const { response, elapsedMs } = await timed(postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version)));

    expect(response.status).toBe(200);
    expectAboutTwoSeconds(elapsedMs);
    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(response).at(-1)).toMatchObject({ kind: 'book', outcome: 'unavailable', unavailableCause: 'timeout' });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.history[0]).toMatchObject({
      fromStatus: 'BOOKING_PENDING_CHECK',
      toStatus: 'BOOKING_FAILED',
      actor: ELLA,
      reason: 'Core banking (simulated) did not answer in time (timeout); the outcome is unknown. A retry with the same key is safe.',
    });
  });

  it('Core banking commits and then times out', async () => {
    const maria = await mariaPending();
    faults.setMode('core_banking', 'timeout_after_commit');

    const { response, elapsedMs } = await timed(postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version)));

    expect(response.status).toBe(200);
    expectAboutTwoSeconds(elapsedMs);
    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(response).at(-1)).toMatchObject({ outcome: 'unavailable', unavailableCause: 'timeout' });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.history[0]).toMatchObject({
      actor: ELLA,
      reason: 'Core banking (simulated) did not answer in time (timeout); the outcome is unknown. A retry with the same key is safe.',
    });
    const accounts = await coreAccounts(maria.id);
    expect(accounts).toHaveLength(1);
    const [booking] = await storedBookings(testApp, maria.id);
    expect(accounts[0]?.idempotency_key).toBe(booking?.booking_key);
    expect(read.loanAccount).toBeNull();
    expect(read.booking?.attempts[0]?.accountNumber).toBeNull();
  });

  it('Core refuses because the application is already booked', async () => {
    const maria = await mariaPending();
    const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
    const existing = await core.createLoanAccount({
      tenantId: SEED_IDS.tenant,
      idempotencyKey: randomUUID(),
      externalReference: maria.id,
      borrowerReference: SEED_IDS.applicants.mariaSantos,
      principal: maria.offer.amount,
      tenorMonths: maria.offer.tenorMonths,
      monthlyAddOnRatePercent: maria.offer.monthlyAddOnRatePercent,
      processingFeeRatePercent: maria.offer.processingFeeRatePercent,
    });

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(response).at(-1)).toMatchObject({
      kind: 'book',
      outcome: 'rejected',
      rejectionCode: 'ALREADY_BOOKED',
      accountNumber: existing.accountNumber,
    });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.history[0]).toMatchObject({
      fromStatus: 'BOOKING_PENDING_CHECK',
      toStatus: 'BOOKING_FAILED',
      actor: ELLA,
      reason: `Core banking (simulated) refused the booking (ALREADY_BOOKED, account ${existing.accountNumber}).`,
    });
    const accounts = await coreAccounts(maria.id);
    expect(accounts.map((row) => row.account_number)).toEqual([existing.accountNumber]);
  });

  it('a failed check keeps its check: the booking shows Ella as the checker and the next check is refused as INVALID_STATUS_TRANSITION', async () => {
    const maria = await mariaPending();
    faults.setMode('core_banking', 'outage');
    const first = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(resultOf(first)).toMatchObject({ status: 'BOOKING_FAILED', version: 6 });
    faults.setMode('core_banking', 'normal');
    const watch = watchServices();

    const second = await postCheck(testApp, tokens.ella, maria.id, checkBody(6));

    expectProblem(second, 409, 'INVALID_STATUS_TRANSITION');
    watch.expectNone();
    expect(await rows('SELECT 1 FROM booking_checks WHERE application_id = $1', [maria.id])).toHaveLength(1);
  });
});

// ===========================================================================
// loan-booking: Checking a booking is idempotent
// ===========================================================================

describe('loan-booking: checking a booking is idempotent', () => {
  it('Check sent twice', async () => {
    const maria = await mariaPending();
    const key = randomUUID();
    const first = await postCheck(testApp, tokens.ella, maria.id, checkBody(5), key);
    expect(first.status).toBe(200);
    const before = await snapshot(maria.id);
    const historyBefore = (await readCase(testApp, tokens.ella, maria.id)).history;
    const coreBefore = await coreSimRows(testApp);
    const watch = watchServices();

    const second = await postCheck(testApp, tokens.ella, maria.id, checkBody(5), key);

    expect(first.headers[REPLAYED]).toBeUndefined();
    expect(second.status).toBe(200);
    expect(second.headers[REPLAYED]).toBe('true');
    expect(second.body).toEqual(first.body);
    watch.expectNone();
    expect(await coreSimRows(testApp)).toEqual(coreBefore);
    expect(await snapshot(maria.id)).toEqual(before);
    const read = await readCase(testApp, tokens.ella, maria.id);
    expect(read.history).toEqual(historyBefore);
    expect(entryFor(read, 'BOOKING_PENDING_CHECK', 'BOOKED')).toHaveLength(1);
    expect(await coreAccounts(maria.id)).toHaveLength(1);
  });

  it('A repeat while the check is still paying out', async () => {
    const maria = await mariaPending();
    const key = randomUUID();
    const held = holdPayout();
    const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
    const watched = [jest.spyOn(core, 'createLoanAccount'), jest.spyOn(core, 'quote'), jest.spyOn(core, 'findLoanAccount')];
    const payoutCall = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT).disburse as jest.Mock;
    const first = postCheck(testApp, tokens.ella, maria.id, checkBody(5), key);
    let repeat: Awaited<ReturnType<typeof postCheck>>;
    let before: unknown;
    let after: unknown;
    let callsBefore: number[];
    let callsAfter: number[];
    try {
      await held.reached;
      before = await snapshot(maria.id);
      expect((before as { case: { status: string; version: number } }).case).toMatchObject({ status: 'BOOKED', version: 6 });
      callsBefore = [...watched, payoutCall].map((spy) => spy.mock.calls.length);

      repeat = await postCheck(testApp, tokens.ella, maria.id, checkBody(5), key);

      after = await snapshot(maria.id);
      callsAfter = [...watched, payoutCall].map((spy) => spy.mock.calls.length);
    } finally {
      held.release();
    }
    const finished = await first;

    expect(repeat.status).toBe(200);
    expect(repeat.headers[REPLAYED]).toBe('true');
    expect(resultOf(repeat)).toMatchObject({ applicationId: maria.id, status: 'BOOKED', version: 6 });
    expect(attemptsOf(repeat).map((attempt) => attempt.kind)).toEqual(['book']);
    expect(bookAttempt(attemptsOf(repeat))?.accountNumber).toMatch(ACCOUNT_NUMBER);
    expect(after).toEqual(before);
    expect(callsAfter).toEqual(callsBefore);

    expect(finished.status).toBe(200);
    expect(finished.headers[REPLAYED]).toBeUndefined();
    expect(resultOf(finished)).toMatchObject({ applicationId: maria.id, status: 'DISBURSED', version: 7 });
    expect(bookAttempt(attemptsOf(finished))?.accountNumber).toBe(bookAttempt(attemptsOf(repeat))?.accountNumber);
    expect(payoutAttempts(attemptsOf(finished))[0]?.disbursementReference).toMatch(PAYOUT_REFERENCE);

    const settled = await snapshot(maria.id);
    const callsSettled = [...watched, payoutCall].map((spy) => spy.mock.calls.length);
    const again = await postCheck(testApp, tokens.ella, maria.id, checkBody(5), key);

    expect(again.status).toBe(200);
    expect(again.headers[REPLAYED]).toBe('true');
    expect(again.body).toEqual(finished.body);
    expect(await snapshot(maria.id)).toEqual(settled);
    expect([...watched, payoutCall].map((spy) => spy.mock.calls.length)).toEqual(callsSettled);
    expect(callsSettled).toEqual([1, 0, 0, 1]);
    expect(await coreAccounts(maria.id)).toHaveLength(1);
    expect(await corePayouts(maria.id)).toHaveLength(1);
  });

  it('a failed check sent twice answers the original failure and does not call the core again', async () => {
    const maria = await mariaPending();
    faults.setMode('core_banking', 'outage');
    const key = randomUUID();
    const first = await postCheck(testApp, tokens.ella, maria.id, checkBody(5), key);
    expect(resultOf(first).status).toBe('BOOKING_FAILED');
    faults.setMode('core_banking', 'normal');
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const second = await postCheck(testApp, tokens.ella, maria.id, checkBody(5), key);

    expect(second.status).toBe(200);
    expect(second.headers[REPLAYED]).toBe('true');
    expect(second.body).toEqual(first.body);
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
    expect(await coreAccounts(maria.id)).toEqual([]);
  });

  it('two sends of the same check key and request at the same time record one check and both answer 200', async () => {
    const maria = await mariaPending();
    const key = randomUUID();

    const [a, b] = await Promise.all([
      postCheck(testApp, tokens.ella, maria.id, checkBody(5), key),
      postCheck(testApp, tokens.ella, maria.id, checkBody(5), key),
    ]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await rows('SELECT 1 FROM booking_checks WHERE application_id = $1', [maria.id])).toHaveLength(1);
    expect(entryFor(await readCase(testApp, tokens.ella, maria.id), 'BOOKING_PENDING_CHECK', 'BOOKED')).toHaveLength(1);
    expect(await coreAccounts(maria.id)).toHaveLength(1);
  });

  it('Same check key from another supervisor', async () => {
    const maria = await mariaPending();
    const key = randomUUID();
    expect((await postCheck(testApp, tokens.ella, maria.id, checkBody(5), key)).status).toBe(200);
    const before = await snapshot(maria.id);
    const historyBefore = (await readCase(testApp, tokens.ella, maria.id)).history;
    const coreBefore = await coreSimRows(testApp);
    const watch = watchServices();
    expect(FIXTURE_STAFF.lito.role).toBe('loan_operations_supervisor');

    const response = await postCheck(testApp, tokens.lito, maria.id, checkBody(5), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await coreSimRows(testApp)).toEqual(coreBefore);
    expect(await snapshot(maria.id)).toEqual(before);
    const read = await readCase(testApp, tokens.ella, maria.id);
    expect(read.history).toEqual(historyBefore);
    expect(read.booking?.checker?.displayName).toBe('Ella Reyes');
    expect(await rows('SELECT checker_id FROM booking_checks WHERE application_id = $1', [maria.id])).toEqual([{ checker_id: SEED_IDS.staff.ellaReyes }]);
  });

  it.each([
    ['no Idempotency-Key header', null],
    ['an empty Idempotency-Key', ''],
    ['an Idempotency-Key that is not a UUID', 'not-a-uuid'],
    ['an Idempotency-Key that is a UUID with a suffix', `${randomUUID()}-x`],
  ])('Missing idempotency key on check: %s is 422 with a field error for Idempotency-Key, the core receives no request and nothing is stored', async (_label, key) => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(5), key);

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toContain('Idempotency-Key');
    watch.expectNone();
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Same check key used on another case', async () => {
    const maria = await mariaPending();
    const joel = await joelPending();
    const key = randomUUID();
    expect((await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version), key)).status).toBe(200);
    const before = await snapshot(joel.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await coreAccounts(joel.id)).toEqual([]);
    expect(await snapshot(joel.id)).toEqual(before);
    expect(before).toMatchObject({ case: { status: 'BOOKING_PENDING_CHECK', version: joel.version } });
  });

  it('Same check key with another version', async () => {
    const maria = await mariaPending();
    const key = randomUUID();
    expect((await postCheck(testApp, tokens.ella, maria.id, checkBody(5), key)).status).toBe(200);
    const before = await snapshot(maria.id);

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(6), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it('Submit key reused for a check', async () => {
    const accepted = await mariaOfferAccepted(testApp, tokens);
    const submitKey = randomUUID();
    const submit = await postBooking(testApp, tokens.marco, accepted.id, bookingBody(accepted.version), submitKey);
    expect(resultOf(submit)).toMatchObject({ status: 'BOOKING_PENDING_CHECK', version: 5 });
    const before = await snapshot(accepted.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.ella, accepted.id, checkBody(5), submitKey);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    watch.expectNone();
    expect(await snapshot(accepted.id)).toEqual(before);
    const read = await readCase(testApp, tokens.ella, accepted.id);
    expect(read).toMatchObject({ status: 'BOOKING_PENDING_CHECK', version: 5 });
    expect(read.booking?.checker).toBeNull();
    expect(read.booking?.attempts).toEqual([]);
    expect(entryFor(read, 'OFFER_ACCEPTED', 'BOOKING_PENDING_CHECK')).toHaveLength(1);
    expect(read.history[0]?.toStatus).toBe('BOOKING_PENDING_CHECK');
  });

  it('a check key reused for a booking submit is refused too: the lookup crosses tables in both directions', async () => {
    const maria = await mariaPending();
    const joelAccepted = await joelOfferAccepted(testApp, tokens);
    const checkKey = randomUUID();
    expect((await postCheck(testApp, tokens.ella, maria.id, checkBody(5), checkKey)).status).toBe(200);
    const before = await storedCase(testApp, joelAccepted.id);

    const response = await postBooking(testApp, tokens.marco, joelAccepted.id, bookingBody(joelAccepted.version, DESTINATION_F2), checkKey);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    expect(await storedCase(testApp, joelAccepted.id)).toEqual(before);
    expect(before.bookings).toBe(0);
  });
});

// ===========================================================================
// loan-booking: Concurrent checks on one case have one winner
// ===========================================================================

describe('loan-booking: concurrent checks on one case have one winner', () => {
  it('Two checks at the same time: both pass their checks and reach the core before either commits, exactly one books and the other is 409 CONCURRENT_UPDATE', async () => {
    const maria = await mariaPending();
    expect(maria.version).toBe(5);
    const barrier = await holdApplicationRow(owner, maria.id);
    let responses: Awaited<ReturnType<typeof postCheck>>[];
    try {
      const first = postCheck(testApp, tokens.ella, maria.id, checkBody(5));
      const second = postCheck(testApp, tokens.ella, maria.id, checkBody(5));
      const parked = await barrier.untilBlocked(2);
      // Both requests are waiting to write, not still reading: no parked statement is a plain read.
      expect(parked.filter((statement) => /^\s*select\b/i.test(statement) && !/\bfor\s+(no\s+key\s+)?update\b/i.test(statement))).toEqual([]);
      expect(await coreAccounts(maria.id)).toHaveLength(1);
      await barrier.release();
      responses = await Promise.all([first, second]);
    } finally {
      await barrier.release();
    }

    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([200, 409]);
    expectProblem(responses.find((response) => response.status === 409)!, 409, 'CONCURRENT_UPDATE');
    expect(await coreAccounts(maria.id)).toHaveLength(1);
    const read = await readCase(testApp, tokens.ella, maria.id);
    expect(entryFor(read, 'BOOKING_PENDING_CHECK', 'BOOKED')).toHaveLength(1);
    expect(await rows('SELECT 1 FROM booking_checks WHERE application_id = $1', [maria.id])).toHaveLength(1);
    expect(await rows('SELECT 1 FROM booking_attempts WHERE application_id = $1 AND kind = $2 AND outcome = $3', [maria.id, 'book', 'succeeded'])).toHaveLength(1);
  });

  it('The case can be read while the core is answering', async () => {
    const maria = await mariaPending();
    faults.setMode('core_banking', 'timeout');
    const watch = watchServices();
    const check = postCheck(testApp, tokens.ella, maria.id, checkBody(5));
    const giveUpAt = Date.now() + 1500;
    while (watch.createCalls().mock.calls.length === 0 && Date.now() < giveUpAt) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(watch.createCalls()).toHaveBeenCalledTimes(1);

    const { response: read, elapsedMs } = await timed(
      Promise.resolve(testApp.http().get(apiPath(`/applications/${maria.id}`)).set(bearer(tokens.marco))),
    );

    expect(read.status).toBe(200);
    expect((read.body as ApplicationDetail).status).toBe('BOOKING_PENDING_CHECK');
    expect(elapsedMs).toBeLessThan(SERVICE_TIMEOUT_MS / 2);
    expect((await check).status).toBe(200);
  });
});

// ===========================================================================
// loan-disbursement: the payout under the check
// ===========================================================================

describe("loan-disbursement: the supervisor's check pays out the net proceeds once the loan is booked", () => {
  it("F1, Maria Santos is booked and disbursed by Ella Reyes's check", async () => {
    const maria = await mariaPending();

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(response.status).toBe(200);
    expect(resultOf(response)).toMatchObject({ applicationId: maria.id, status: 'DISBURSED', version: 7 });
    const read = await readCase(testApp, tokens.marco, maria.id);
    const reference = payoutAttempts(attemptsOf(response))[0]?.disbursementReference;
    expect(reference).toMatch(PAYOUT_REFERENCE);
    expect(read.history[0]).toMatchObject({
      fromStatus: 'BOOKED',
      toStatus: 'DISBURSED',
      actor: ELLA,
      reason: `Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference ${reference} (Simulated disbursement).`,
    });
    expect(read.history[1]).toMatchObject({ fromStatus: 'BOOKING_PENDING_CHECK', toStatus: 'BOOKED', actor: ELLA });
  });

  it("F1, Maria Santos is booked and disbursed by Ella Reyes's check: a following read shows the disbursement", async () => {
    const maria = await mariaPending();
    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    const accountNumber = bookAttempt(attemptsOf(response))?.accountNumber;

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.disbursement).toMatchObject({
      netAmount: '147000.00',
      processingFeeDeducted: '3000.00',
      destinationAccount: '100200300401',
      accountNumber,
      provider: 'Simulated disbursement',
      simulated: true,
    });
    expect(read.disbursement?.reference).toMatch(PAYOUT_REFERENCE);
    expect(read.disbursement?.reference).toBe(payoutAttempts(attemptsOf(response))[0]?.disbursementReference);
    expect(typeof read.disbursement?.disbursedAt).toBe('string');
  });

  it('F2, Joel Reyes is booked and disbursed', async () => {
    const joel = await joelPending();

    const response = await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('DISBURSED');
    const read = await readCase(testApp, tokens.marco, joel.id);
    const reference = payoutAttempts(attemptsOf(response))[0]?.disbursementReference;
    expect(reference).toMatch(PAYOUT_REFERENCE);
    expect(read.history[0]).toMatchObject({
      fromStatus: 'BOOKED',
      toStatus: 'DISBURSED',
      actor: ELLA,
      reason: `Disbursed ₱117,600.00 net of the ₱2,400.00 processing fee. Reference ${reference} (Simulated disbursement).`,
    });
  });

  it('F2, Joel Reyes is booked and disbursed: a following read shows the disbursement', async () => {
    const joel = await joelPending();
    await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version));

    const read = await readCase(testApp, tokens.marco, joel.id);

    expect(read.disbursement).toMatchObject({ netAmount: '117600.00', processingFeeDeducted: '2400.00', destinationAccount: '100200300402' });
  });

  it('One payout in the simulated service', async () => {
    const maria = await mariaPending();
    expect((await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version))).status).toBe(200);

    const payouts = await corePayouts(maria.id);

    expect(payouts).toHaveLength(1);
    const [booking] = await storedBookings(testApp, maria.id);
    const [account] = await coreAccounts(maria.id);
    expect(payouts[0]).toMatchObject({
      idempotency_key: booking?.disbursement_key,
      amount: '147000.00',
      destination_account: '100200300401',
      account_number: account?.account_number,
    });
  });

  it('No payout when the booking fails', async () => {
    const maria = await mariaPending();
    faults.setMode('core_banking', 'outage');
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(resultOf(response).status).toBe('BOOKING_FAILED');
    expect(watch.disburseCalls()).not.toHaveBeenCalled();
    expect(await rows("SELECT 1 FROM booking_attempts WHERE application_id = $1 AND kind = 'disburse'", [maria.id])).toEqual([]);
    expect(await corePayouts(maria.id)).toEqual([]);
    expect((await readCase(testApp, tokens.marco, maria.id)).disbursement).toBeNull();
  });

  it('the payout is not attempted for a check refused before the core call', async () => {
    const maria = await mariaPending();
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.marco, maria.id, checkBody(maria.version));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    watch.expectNone();
    expect(await corePayouts(maria.id)).toEqual([]);
  });
});

describe("loan-disbursement: net proceeds are the booked account's principal minus its processing fee", () => {
  it('F1 net proceeds: the amount sent to the simulated disbursement service is "147000.00"', async () => {
    const maria = await mariaPending();
    const watch = watchServices();

    await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(watch.disburseCalls()).toHaveBeenCalledTimes(1);
    const [sent] = watch.disburseCalls().mock.calls[0] as [{ amount: string; destinationAccount: string; accountNumber: string; idempotencyKey: string }];
    const [booking] = await storedBookings(testApp, maria.id);
    const [account] = await coreAccounts(maria.id);
    expect(sent).toMatchObject({
      amount: '147000.00',
      destinationAccount: '100200300401',
      accountNumber: account?.account_number,
      idempotencyKey: booking?.disbursement_key,
    });
  });

  it('F2 net proceeds: the amount sent to the simulated disbursement service is "117600.00"', async () => {
    const joel = await joelPending();
    const watch = watchServices();

    await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version));

    const [sent] = watch.disburseCalls().mock.calls[0] as [{ amount: string; destinationAccount: string }];
    expect(sent).toMatchObject({ amount: '117600.00', destinationAccount: '100200300402' });
  });

  it('Amounts are decimal strings: the check answers the payout attempt\'s figures as strings', async () => {
    const joel = await joelPending();

    const response = await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version));

    const [payout] = payoutAttempts(attemptsOf(response));
    expect(payout).toMatchObject({ netAmount: '117600.00', processingFee: '2400.00', disbursedAmount: '117600.00' });
    expect(typeof payout?.netAmount).toBe('string');
    expect(typeof payout?.processingFee).toBe('string');
    expect(typeof payout?.disbursedAmount).toBe('string');
    expect(centavos(payout!.netAmount!) + centavos(payout!.processingFee!)).toBe(centavos('120000.00'));
  });

  it('Amounts are decimal strings', async () => {
    const joel = await joelPending();
    const response = await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version));
    expect(resultOf(response).status).toBe('DISBURSED');

    const read = await readCase(testApp, tokens.marco, joel.id);

    expect(read.disbursement?.netAmount).toBe('117600.00');
    expect(read.disbursement?.processingFeeDeducted).toBe('2400.00');
    expect(typeof read.disbursement?.netAmount).toBe('string');
    expect(typeof read.disbursement?.processingFeeDeducted).toBe('string');
    const payout = payoutAttemptsOf(read);
    expect(payout[0]?.netAmount).toBe('117600.00');
    expect(typeof payout[0]?.netAmount).toBe('string');
    expect(typeof payout[0]?.processingFee).toBe('string');
    expect(centavos(read.disbursement!.netAmount) + centavos(read.disbursement!.processingFeeDeducted)).toBe(centavos('120000.00'));
  });
});

function payoutAttemptsOf(detail: ApplicationDetail): BookingAttemptView[] {
  return payoutAttempts(detail.booking?.attempts ?? []);
}

describe('loan-disbursement: the payout is compared with the booked account before the case is disbursed', () => {
  it('Payout agrees', async () => {
    const maria = await mariaPending();

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(resultOf(response).status).toBe('DISBURSED');
    expect((await readCase(testApp, tokens.marco, maria.id)).status).toBe('DISBURSED');
  });

  it('Payout amount differs', async () => {
    const maria = await mariaPending();
    payoutReturns((payout) => ({ ...payout, amount: '147000.01' }));

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKED');
    const read = await readCase(testApp, tokens.marco, maria.id);
    const attempts = payoutAttemptsOf(read);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ outcome: 'mismatch', mismatchFields: ['amount'] });
    expect(attempts[0]?.accountNumber).toMatch(ACCOUNT_NUMBER);
    expect(read.history[0]).toMatchObject({ fromStatus: 'BOOKING_PENDING_CHECK', toStatus: 'BOOKED', actor: ELLA });
    expect(read.status).toBe('BOOKED');
    expect(read.actions.retryDisbursement).toBe(false);
    expect(read.disbursement).toBeNull();
  });

  it('Payout destination differs', async () => {
    const joel = await joelPending();
    payoutReturns((payout) => ({ ...payout, destinationAccount: '100200300499' }));

    const response = await postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version));

    expect(resultOf(response).status).toBe('BOOKED');
    const read = await readCase(testApp, tokens.marco, joel.id);
    expect(read.status).toBe('BOOKED');
    expect(payoutAttemptsOf(read)[0]).toMatchObject({ outcome: 'mismatch', mismatchFields: ['destination'] });
  });

  it('Payout account differs', async () => {
    const maria = await mariaPending();
    payoutReturns((payout) => ({ ...payout, accountNumber: 'SIM-LA-999999' }));

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(resultOf(response).status).toBe('BOOKED');
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.status).toBe('BOOKED');
    expect(payoutAttemptsOf(read)[0]).toMatchObject({ outcome: 'mismatch', mismatchFields: ['accountNumber'] });
  });

  it('a payout mismatch writes no history entry beyond the booking', async () => {
    const maria = await mariaPending();
    payoutReturns((payout) => ({ ...payout, amount: '147000.01' }));

    await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(afterAcceptance(read).map((entry) => `${entry.fromStatus} > ${entry.toStatus}`)).toEqual([
      'OFFER_ACCEPTED > BOOKING_PENDING_CHECK',
      'BOOKING_PENDING_CHECK > BOOKED',
    ]);
  });
});

describe('loan-disbursement: a payout that fails leaves the case booked', () => {
  it('Disbursement in outage during the check', async () => {
    const maria = await mariaPending();
    faults.setMode('disbursement', 'outage');

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKED');
    expect(bookAttempt(attemptsOf(response))?.accountNumber).toMatch(ACCOUNT_NUMBER);
    const read = await readCase(testApp, tokens.marco, maria.id);
    const attempts = payoutAttemptsOf(read);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ outcome: 'unavailable', unavailableCause: 'outage' });
    expect(read.history[0]).toMatchObject({ fromStatus: 'BOOKING_PENDING_CHECK', toStatus: 'BOOKED', actor: ELLA });
    expect(afterAcceptance(read)).toHaveLength(2);
    expect(await corePayouts(maria.id)).toEqual([]);
  });

  it('Disbursement times out during the check', async () => {
    const joel = await joelPending();
    faults.setMode('disbursement', 'timeout');

    const { response, elapsedMs } = await timed(postCheck(testApp, tokens.ella, joel.id, checkBody(joel.version)));

    expect(response.status).toBe(200);
    expectAboutTwoSeconds(elapsedMs);
    expect(resultOf(response).status).toBe('BOOKED');
    const attempts = payoutAttemptsOf(await readCase(testApp, tokens.marco, joel.id));
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ outcome: 'unavailable', unavailableCause: 'timeout' });
  });

  it("a failed payout leaves the check's own result at the BOOKED version, with no payout note", async () => {
    const maria = await mariaPending();
    faults.setMode('disbursement', 'outage');

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(resultOf(response)).toMatchObject({ applicationId: maria.id, status: 'BOOKED', version: 6 });
    expect(resultOf(response).payout).toBeUndefined();
    expect((await storedCase(testApp, maria.id)).version).toBe(6);
  });
});

describe('loan-disbursement: a payout the disbursement service refuses leaves the case booked with no retry', () => {
  it('The service already holds a payout for the account', async () => {
    const maria = await mariaPending();
    const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
    jest.spyOn(service, 'disburse').mockRejectedValue(new ServiceRejectedError('disbursement', 'ALREADY_DISBURSED'));

    const response = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKED');
    const read = await readCase(testApp, tokens.marco, maria.id);
    const attempts = payoutAttemptsOf(read);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ outcome: 'rejected', rejectionCode: 'ALREADY_DISBURSED' });
    expect(read.actions.retryDisbursement).toBe(false);
    expect(afterAcceptance(read)).toHaveLength(2);
  });
});

// ===========================================================================
// application-lifecycle: F1 booked and disbursed
// ===========================================================================

describe('application-lifecycle: every status change appends a case history entry', () => {
  it('F1 booked and disbursed', async () => {
    const accepted = await mariaOfferAccepted(testApp, tokens);
    expect([faults.getMode('core_banking'), faults.getMode('disbursement')]).toEqual(['normal', 'normal']);
    const submit = await postBooking(testApp, tokens.marco, accepted.id, bookingBody(accepted.version, '100200300401'));
    expect(submit.status).toBe(200);
    const check = await postCheck(testApp, tokens.ella, accepted.id, checkBody(resultOf(submit).version));
    expect(check.status).toBe(200);

    const read = await readCase(testApp, tokens.marco, accepted.id);

    const entries = afterAcceptance(read);
    expect(entries.map((entry) => [entry.fromStatus, entry.toStatus, entry.actor.displayName, entry.actor.roleLabel])).toEqual([
      ['OFFER_ACCEPTED', 'BOOKING_PENDING_CHECK', 'Marco Bautista', 'Loan operations'],
      ['BOOKING_PENDING_CHECK', 'BOOKED', 'Ella Reyes', 'Loan operations supervisor'],
      ['BOOKED', 'DISBURSED', 'Ella Reyes', 'Loan operations supervisor'],
    ]);
    expect(entries.every((entry) => entry.actor.kind === 'staff')).toBe(true);
    expect(entries[0]?.reason).toBe('Booking submitted for check. Payout to synthetic account ending 0401.');
    expect(entries[1]?.reason).toMatch(/^Checked and booked\. Loan account SIM-LA-\d{6} \(Simulated core banking\)\.$/);
    expect(entries[2]?.reason).toMatch(/^Disbursed ₱147,000\.00 net of the ₱3,000\.00 processing fee\. Reference SIM-DB-\d{6} \(Simulated disbursement\)\.$/);
    for (const entry of entries) {
      expect(entry.reason).not.toMatch(NO_PERSON);
    }
    expect(read.status).toBe('DISBURSED');
  });

  it('the history of a failed check names the staff user as actor and no person in any reason', async () => {
    const maria = await mariaPending();
    faults.setMode('core_banking', 'timeout_after_commit');

    await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));

    const read = await readCase(testApp, tokens.marco, maria.id);
    const entries = afterAcceptance(read);
    expect(entries.map((entry) => [entry.toStatus, entry.actor.displayName, entry.actor.roleLabel])).toEqual([
      ['BOOKING_PENDING_CHECK', 'Marco Bautista', 'Loan operations'],
      ['BOOKING_FAILED', 'Ella Reyes', 'Loan operations supervisor'],
    ]);
    for (const entry of entries) {
      expect(entry.reason).not.toMatch(NO_PERSON);
    }
  });
});

// ===========================================================================
// application-lifecycle and role-access: who may check
// ===========================================================================

describe('application-lifecycle: loan operations cannot check a booking', () => {
  it("Loan operations cannot check a booking: Marco Bautista's check is 403 ROLE_NOT_ALLOWED and the application is unchanged", async () => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const historyBefore = (await readCase(testApp, tokens.marco, maria.id)).history;

    const response = await postCheck(testApp, tokens.marco, maria.id, checkBody(5));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expect(await snapshot(maria.id)).toEqual(before);
    expect(before).toMatchObject({ case: { status: 'BOOKING_PENDING_CHECK', version: 5 } });
    expect((await readCase(testApp, tokens.marco, maria.id)).history).toEqual(historyBefore);
  });
});

describe('role-access: the booking check', () => {
  it("Loan operations cannot check a booking: a valid body and a new Idempotency-Key, nothing is sent to the core and the case is unchanged", async () => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const coreBefore = await coreSimRows(testApp);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens.marco, maria.id, checkBody(5), randomUUID());

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    watch.expectNone();
    expect(await coreSimRows(testApp)).toEqual(coreBefore);
    expect(await snapshot(maria.id)).toEqual(before);
  });

  it.each([
    ['Paolo Tan (loan officer)', 'paolo', 403],
    ['Rina Aquino (approver)', 'rina', 403],
    ['Ben Castro (approver)', 'ben', 403],
    ['Marco Bautista (loan operations)', 'marco', 403],
    ['Nina Cruz (loan operations)', 'nina', 403],
    ['Leo Santiago (tenant administrator, admin console)', 'leo', 403],
    ['Ella Reyes (loan operations supervisor)', 'ella', 200],
    ['Lito Ramos (loan operations supervisor)', 'lito', 200],
  ] as const)('Every role against every endpoint, POST /booking/check: %s gets %s', async (_label, who, expected) => {
    const maria = await mariaPending();
    const before = await snapshot(maria.id);
    const watch = watchServices();

    const response = await postCheck(testApp, tokens[who], maria.id, checkBody(maria.version));

    expect(response.status).toBe(expected);
    if (expected === 403) {
      const problem = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
      expect(problem.detail).toMatch(/cannot use this|can't open this case/);
      watch.expectNone();
      expect(await snapshot(maria.id)).toEqual(before);
    } else {
      expect(resultOf(response).applicationId).toBe(maria.id);
      expect(bookAttempt(attemptsOf(response))?.outcome).toBe('succeeded');
    }
  });
});
