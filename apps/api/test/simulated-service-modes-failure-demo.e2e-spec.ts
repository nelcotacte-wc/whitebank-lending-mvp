import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import type {
  BookingActionResult,
  BookingAttemptView,
  SimulatedServiceModeChangesView,
  SimulatedServiceModesView,
} from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { v1 } from './support/api-paths';
import { resetApplications } from './support/applications';
import {
  type BookingTokens,
  bookingBody,
  checkBody,
  exceptionOf,
  listBookingExceptions,
  listRows,
  mariaOfferAccepted,
  postBooking,
  postBookingRetry,
  postCheck,
  readCase,
  rowFor,
  signInEveryoneWithFixtures,
  storedCase,
} from './support/booking-support';
import { createTestApp, ownerConnection, resetAndSeed, resetThrottles, type TestApp } from './support/test-app';
import { bearer } from './support/tokens';

/**
 * AIM-9, task 8.2: the simulated-service-modes Scenario "Failure demo through the admin switch". Both switches of
 * core banking are made by the tenant administrator over HTTP (PUT /admin/simulated-services/core_banking/mode);
 * SimulatedServiceFaults.setMode is not used. The booking is driven through slice 4b's endpoints and support helpers.
 * The service timeout is short, as in the booking e2e tests, so the timed-out check returns quickly.
 */
const SERVICES_PATH = v1('/admin/simulated-services');
const CORE_MODE_PATH = `${SERVICES_PATH}/core_banking/mode`;
const CHANGES_PATH = `${SERVICES_PATH}/mode-changes`;
const SERVICE_TIMEOUT_MS = 500;
const ACCOUNT_NUMBER = /^SIM-LA-\d{6}$/;

let testApp: TestApp;
let tokens: BookingTokens;
let owner: DataSource;

beforeAll(async () => {
  testApp = await createTestApp({
    env: {
      SIM_CREDIT_BUREAU_MODE: '',
      SIM_KYC_AML_MODE: '',
      SIM_E_SIGNATURE_MODE: '',
      SIM_CORE_BANKING_MODE: '',
      SIM_DISBURSEMENT_MODE: '',
      SIM_SERVICE_TIMEOUT_MS: String(SERVICE_TIMEOUT_MS),
    },
  });
  await resetAndSeed(testApp.app);
  owner = await ownerConnection(testApp.app);
  tokens = await signInEveryoneWithFixtures(testApp);
}, 120_000);

beforeEach(async () => {
  // Each test starts with a clear mode-change limit (10 per administrator per minute).
  resetThrottles(testApp.app);
  // A test that failed mid-demo may have left core banking switched; start each test from normal, then empty the
  // record so the switch made here is not counted.
  expect((await switchCore('normal')).status).toBe(200);
  await resetApplications(testApp);
  await owner.query('TRUNCATE simulated_service_mode_changes');
});

afterAll(async () => {
  // Leave core banking normal, through the same admin switch the tests use.
  try {
    await switchCore('normal');
  } finally {
    await testApp.app.close();
  }
});

const switchCore = (mode: string) => testApp.http().put(CORE_MODE_PATH).set(bearer(tokens.leo)).send({ mode });

async function coreMode(): Promise<string | undefined> {
  const response = await testApp.http().get(SERVICES_PATH).set(bearer(tokens.leo));
  expect(response.status).toBe(200);
  return (response.body as SimulatedServiceModesView).services.find((entry) => entry.service === 'core_banking')?.mode;
}

const resultOf = (response: { body: unknown }): BookingActionResult => response.body as BookingActionResult;
const attemptsOf = (response: { body: unknown }): readonly BookingAttemptView[] => resultOf(response).outcome as readonly BookingAttemptView[];

const coreAccounts = (id: string): Promise<{ account_number: string; idempotency_key: string }[]> =>
  owner.query('SELECT account_number, idempotency_key FROM core_sim.loan_accounts WHERE external_reference = $1', [id]);

/** The first core account's number; a clear failure when core banking holds none. */
function firstAccountNumber(rows: readonly { account_number: string }[]): string {
  const [first] = rows;
  if (!first) {
    throw new Error('Expected core banking to hold a loan account for the case, but it holds none.');
  }
  return first.account_number;
}

/**
 * Maria Santos in BOOKING_PENDING_CHECK, submitted by Marco Bautista. The offer is prepared and accepted before core
 * banking is switched, because a quote also hangs in timeout_after_commit.
 */
async function mariaPendingCheck(): Promise<{ id: string; version: number }> {
  const accepted = await mariaOfferAccepted(testApp, tokens);
  const submitted = await postBooking(testApp, tokens.marco, accepted.id, bookingBody(accepted.version));
  expect(submitted.status).toBe(200);
  expect(resultOf(submitted).status).toBe('BOOKING_PENDING_CHECK');
  return { id: accepted.id, version: resultOf(submitted).version };
}

describe('simulated-service-modes: a core timeout after commit, switched from the admin console, ends in a safe retry', () => {
  it('Failure demo through the admin switch', async () => {
    const pending = await mariaPendingCheck();
    const switched = await switchCore('timeout_after_commit');
    expect(switched.status).toBe(200);
    expect(await coreMode()).toBe('timeout_after_commit');

    const failed = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version));

    expect(failed.status).toBe(200);
    expect(resultOf(failed).status).toBe('BOOKING_FAILED');
    expect(attemptsOf(failed).at(-1)).toMatchObject({ kind: 'book', outcome: 'unavailable', unavailableCause: 'timeout' });
    const held = await coreAccounts(pending.id);
    expect(held).toHaveLength(1);
    const heldAccount = firstAccountNumber(held);
    expect(heldAccount).toMatch(ACCOUNT_NUMBER);
    for (const token of [tokens.marco, tokens.ella]) {
      const exception = exceptionOf(rowFor(listRows(await listBookingExceptions(testApp, token)), pending.id));
      expect(exception?.label).toBe('Booking failed');
      expect(exception?.cause).toContain('timeout');
    }

    const back = await switchCore('normal');
    expect(back.status).toBe(200);
    expect(await coreMode()).toBe('normal');
    const retried = await postBookingRetry(testApp, tokens.marco, pending.id, checkBody(resultOf(failed).version));

    expect(retried.status).toBe(200);
    // The retry books the case, and the payout that follows BOOKED runs in the same request (loan-disbursement), so the response reads DISBURSED.
    expect(resultOf(retried).status).toBe('DISBURSED');
    expect(attemptsOf(retried).filter((attempt) => attempt.kind === 'book')[0]).toMatchObject({ outcome: 'succeeded', accountNumber: heldAccount });
    const read = await readCase(testApp, tokens.marco, pending.id);
    expect(read.status).toBe('DISBURSED');
    expect(read.history.filter((entry) => entry.fromStatus === 'BOOKING_FAILED' && entry.toStatus === 'BOOKED')).toHaveLength(1);
    expect(read.loanAccount).toMatchObject({ status: 'available', account: { accountNumber: heldAccount } });
    expect((await coreAccounts(pending.id)).map((row) => row.account_number)).toEqual([heldAccount]);
    expect((await storedCase(testApp, pending.id)).status).toBe('DISBURSED');
    expect(rowFor(listRows(await listBookingExceptions(testApp, tokens.marco)), pending.id)).toBeUndefined();
  });

  it('Failure demo through the admin switch: both switches are recorded as tenant administrator changes of core banking', async () => {
    await switchCore('timeout_after_commit');
    await switchCore('normal');

    const response = await testApp.http().get(CHANGES_PATH).set(bearer(tokens.leo));

    expect(response.status).toBe(200);
    const changes = (response.body as SimulatedServiceModeChangesView).changes.filter((change) => change.service === 'core_banking');
    expect(changes).toHaveLength(2);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fromMode: 'normal', toMode: 'timeout_after_commit', source: 'tenant_admin' }),
        expect.objectContaining({ fromMode: 'timeout_after_commit', toMode: 'normal', source: 'tenant_admin' }),
      ]),
    );
    for (const change of changes) {
      expect(change.changedBy).toMatchObject({ userId: SEED_IDS.staff.leoSantiago, displayName: 'Leo Santiago', role: 'tenant_admin' });
    }
  });

  it('Failure demo through the admin switch: the same retry key sent twice still leaves one loan account', async () => {
    const pending = await mariaPendingCheck();
    await switchCore('timeout_after_commit');
    const failed = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version));
    expect(resultOf(failed).status).toBe('BOOKING_FAILED');
    await switchCore('normal');
    const key = randomUUID();

    const first = await postBookingRetry(testApp, tokens.marco, pending.id, checkBody(resultOf(failed).version), key);
    const second = await postBookingRetry(testApp, tokens.marco, pending.id, checkBody(resultOf(failed).version), key);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(resultOf(second).status).toBe('DISBURSED');
    expect(await coreAccounts(pending.id)).toHaveLength(1);
  });
});
