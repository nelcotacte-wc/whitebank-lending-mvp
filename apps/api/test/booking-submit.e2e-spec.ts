import { randomUUID } from 'node:crypto';
import {
  APPLICATION_TRANSITIONS,
  ApplicationLifecycle,
  SEED_IDS,
} from '@whitebank-lending-mvp/base';
import {
  type ApplicationDetail,
  ApplicationStatus,
  type BookingActionResult,
  type BookingView,
  DomainError,
  IDEMPOTENT_REPLAYED_HEADER,
  Role,
} from '@whitebank-lending-mvp/core';
import {
  CORE_BANKING_PORT,
  type CoreBankingPort,
  DISBURSEMENT_PORT,
  type DisbursementPort,
} from '@whitebank-lending-mvp/contracts';
import { DataSource } from 'typeorm';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { apiPath } from './support/api-paths';
import { PERSONAS, resetApplications } from './support/applications';
import {
  type BookingTokens,
  bookingBody,
  checkBody,
  coreSimRows,
  DESTINATION_F1,
  DESTINATION_F2,
  holdApplicationRow,
  joelOfferAccepted,
  mariaAutoApprovedOnly,
  mariaOfferAccepted,
  postBooking,
  postCheck,
  readCase,
  signInEveryoneWithFixtures,
  storedBookings,
  storedCase,
} from './support/booking-support';
import { expectProblem, invalidFields, type ProblemBody } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, ownerConnection, resetAndSeed, type TestApp } from './support/test-app';
import { FIXTURE_STAFF } from './support/staff-fixtures';

/**
 * Task 4.3: the submit half of loan-booking (AIM-7), the booking rows of application-lifecycle, and the booking
 * rows of role-access, through the HTTP API and, for lifecycle moves no endpoint reaches yet, the lifecycle service
 * the API itself runs (on the API's limited database login). The two "at the same time" Scenarios park both requests
 * on a row lock held by the owner login after their pre-checks, so the transaction's guard decides, not the pre-check.
 *
 * Where the application-lifecycle and role-access tests would live otherwise: the existing lifecycle Scenarios are
 * tested in packages/base (lifecycle.scenarios.db.spec.ts) and the existing role-access ones in access.e2e-spec.ts;
 * those files are untouched. The booking rows are here so this file covers the whole of task 4.3.
 */
const REPLAYED = IDEMPOTENT_REPLAYED_HEADER.toLowerCase();
const DESTINATION_MESSAGE = 'Enter a synthetic account number of 10 to 16 digits.';
const PENDING_CHECK_ENTRY = ['OFFER_ACCEPTED', 'BOOKING_PENDING_CHECK'] as const;

let testApp: TestApp;
let tokens: BookingTokens;
let owner: DataSource;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  owner = await ownerConnection(testApp.app);
  tokens = await signInEveryoneWithFixtures(testApp);
}, 120_000);

beforeEach(async () => {
  await resetApplications(testApp);
  await dropHistoryFailure();
  resetFaults();
});

afterEach(async () => {
  await dropHistoryFailure();
  resetFaults();
  jest.restoreAllMocks();
});

afterAll(async () => {
  await testApp.app.close();
});

function resetFaults(): void {
  const faults = testApp.app.get(SimulatedServiceFaults);
  for (const service of ['core_banking', 'disbursement', 'e_signature'] as const) {
    faults.setMode(service, 'normal');
  }
}

// ---------------------------------------------------------------------------
// Reading and asserting
// ---------------------------------------------------------------------------

type Entry = ApplicationDetail['history'][number];

const pendingCheckEntries = (detail: ApplicationDetail): Entry[] =>
  detail.history.filter((entry) => entry.fromStatus === PENDING_CHECK_ENTRY[0] && entry.toStatus === PENDING_CHECK_ENTRY[1]);

const resultOf = (response: { body: unknown }): BookingActionResult => response.body as BookingActionResult;
const bookingOf = (response: { body: unknown }): BookingView => resultOf(response).outcome as BookingView;

function expectFieldError(problem: ProblemBody, field: string, message?: string): void {
  expect(invalidFields(problem)).toContain(field);
  if (message !== undefined) {
    expect(problem.errors).toContainEqual({ field, message });
  }
}

/** Fails the test if the simulated core or the payout service is asked anything while `watch` is on. */
function watchServices(): () => void {
  const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
  const payout = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
  const spies = [
    jest.spyOn(core, 'quote'),
    jest.spyOn(core, 'createLoanAccount'),
    jest.spyOn(core, 'findLoanAccount'),
    jest.spyOn(payout, 'disburse'),
  ];
  return () => {
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
  };
}

/** Maria Santos submitted by Marco Bautista with key K. Returns the case before the submit and the first response. */
async function mariaSubmitted(destination: string = DESTINATION_F1): Promise<{
  before: ApplicationDetail;
  key: string;
  response: Awaited<ReturnType<typeof postBooking>>;
}> {
  const before = await mariaOfferAccepted(testApp, tokens);
  const key = randomUUID();
  const response = await postBooking(testApp, tokens.marco, before.id, bookingBody(before.version, destination), key);
  expect(response.status).toBe(200);
  return { before, key, response };
}

// ===========================================================================
// loan-booking: Loan operations submits the booking of an accepted offer
// ===========================================================================

describe('loan-booking: loan operations submits the booking of an accepted offer', () => {
  it("F1, Marco submits Maria Santos's booking", async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    expect(maria).toMatchObject({ version: 4, status: 'OFFER_ACCEPTED' });
    expect(maria.offer).toMatchObject({
      amount: '150000.00',
      tenorMonths: 24,
      grade: 'A',
      instalmentCount: 24,
      regularInstalment: '8050.00',
      processingFee: '3000.00',
    });
    const coreBefore = await coreSimRows(testApp);
    const expectNoServiceCall = watchServices();

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version, '100200300401'));

    expect(response.status).toBe(200);
    expect(resultOf(response)).toMatchObject({ applicationId: maria.id, status: 'BOOKING_PENDING_CHECK', version: maria.version + 1 });
    expect(bookingOf(response)).toMatchObject({
      maker: { displayName: 'Marco Bautista' },
      destinationAccount: '100200300401',
      checker: null,
      attempts: [],
    });
    const read = await readCase(testApp, tokens.marco, maria.id);
    expect(read.booking).toEqual(bookingOf(response));
    expect(read.history[0]).toMatchObject({
      fromStatus: 'OFFER_ACCEPTED',
      toStatus: 'BOOKING_PENDING_CHECK',
      actor: { displayName: 'Marco Bautista', roleLabel: 'Loan operations' },
      reason: 'Booking submitted for check. Payout to synthetic account ending 0401.',
    });
    expectNoServiceCall();
    expect(await coreSimRows(testApp)).toEqual(coreBefore);
  });

  it("F2, Marco submits Joel Reyes's booking", async () => {
    const joel = await joelOfferAccepted(testApp, tokens);
    expect(joel.offer).toMatchObject({
      amount: '120000.00',
      tenorMonths: 36,
      grade: 'C',
      instalmentCount: 36,
      regularInstalment: '5253.33',
      finalInstalment: '5253.45',
      processingFee: '2400.00',
    });

    const response = await postBooking(testApp, tokens.marco, joel.id, bookingBody(joel.version, DESTINATION_F2));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKING_PENDING_CHECK');
    const read = await readCase(testApp, tokens.marco, joel.id);
    expect(read.history[0]).toMatchObject({
      actor: { displayName: 'Marco Bautista', roleLabel: 'Loan operations' },
      reason: 'Booking submitted for check. Payout to synthetic account ending 0402.',
    });
  });

  it("The server creates the booking's keys", async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const joel = await joelOfferAccepted(testApp, tokens);
    const mariaKey = randomUUID();
    const joelKey = randomUUID();
    expect((await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version), mariaKey)).status).toBe(200);
    expect((await postBooking(testApp, tokens.marco, joel.id, bookingBody(joel.version, DESTINATION_F2), joelKey)).status).toBe(200);

    const [mariaBooking] = await storedBookings(testApp, maria.id);
    const [joelBooking] = await storedBookings(testApp, joel.id);

    const keys = [mariaBooking?.booking_key, mariaBooking?.disbursement_key, joelBooking?.booking_key, joelBooking?.disbursement_key];
    for (const key of keys) {
      expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
      expect([mariaKey, joelKey]).not.toContain(key);
    }
    expect(new Set(keys).size).toBe(4);
  });

  it('a submit while the simulated core banking and disbursement services are in outage still succeeds, because submitting calls neither', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const faults = testApp.app.get(SimulatedServiceFaults);
    faults.setMode('core_banking', 'outage');
    faults.setMode('disbursement', 'outage');
    const expectNoServiceCall = watchServices();

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version));

    expect(response.status).toBe(200);
    expect(resultOf(response).status).toBe('BOOKING_PENDING_CHECK');
    expectNoServiceCall();
  });
});

// ===========================================================================
// loan-booking: The payout destination is a synthetic account number of 10 to 16 digits
// ===========================================================================

describe('loan-booking: the payout destination is a synthetic account number of 10 to 16 digits', () => {
  it('Destination of 9 digits', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version, '100200300'));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'destinationAccount', DESTINATION_MESSAGE);
    expect(await storedCase(testApp, maria.id)).toEqual(before);
    expect(before).toMatchObject({ status: 'OFFER_ACCEPTED', version: maria.version, bookings: 0 });
  });

  it.each([
    ['17 digits', '10020030040100000'],
    ['letters', '10020030040A'],
    ['separators', '1002-0030-0401'],
  ])('Destination of 17 digits, with letters or with separators: %s is refused and nothing is stored', async (_label, destination) => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version, destination));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'destinationAccount', DESTINATION_MESSAGE);
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });

  it.each([
    ['an empty string', ''],
    ['spaces around digits', ' 100200300401 '],
    ['a trailing newline', '100200300401\n'],
    ['a plus sign', '+100200300401'],
    ['a decimal point', '1002003004.1'],
    ['full-width digits', '１００２００３００４０１'],
    ['null', null],
    ['true', true],
    ['an array holding the digits', ['100200300401']],
    ['an object', { account: '100200300401' }],
  ])('a destination of %s is refused with the field error and nothing is stored', async (_label, destination) => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version, destination));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'destinationAccount', DESTINATION_MESSAGE);
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });

  it('Destination missing or sent as a number: no destinationAccount at all', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, { version: maria.version });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'destinationAccount', DESTINATION_MESSAGE);
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });

  it('Destination missing or sent as a number: the JSON number 100200300401', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, { version: maria.version, destinationAccount: 100200300401 });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'destinationAccount', DESTINATION_MESSAGE);
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });

  it('Destinations on the limits are accepted: 10 digits and 16 digits, stored exactly as sent', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const joel = await joelOfferAccepted(testApp, tokens);

    const tenDigits = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version, '1002003004'));
    const sixteenDigits = await postBooking(testApp, tokens.marco, joel.id, bookingBody(joel.version, '1002003004010000'));

    expect([tenDigits.status, sixteenDigits.status]).toEqual([200, 200]);
    expect(bookingOf(tenDigits).destinationAccount).toBe('1002003004');
    expect(bookingOf(sixteenDigits).destinationAccount).toBe('1002003004010000');
    expect((await storedBookings(testApp, maria.id)).map((row) => row.destination_account)).toEqual(['1002003004']);
    expect((await storedBookings(testApp, joel.id)).map((row) => row.destination_account)).toEqual(['1002003004010000']);
  });

  it('a destination with leading zeros is stored exactly as sent, not as a number', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version, '0000012345678'));

    expect(response.status).toBe(200);
    expect((await storedBookings(testApp, maria.id)).map((row) => row.destination_account)).toEqual(['0000012345678']);
  });

  it('a body with no version is refused with 422 and a field error for version', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, { destinationAccount: DESTINATION_F1 });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'version');
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });
});

// ===========================================================================
// loan-booking: Only loan operations submits a booking, from OFFER_ACCEPTED, on the current version
// ===========================================================================

describe('loan-booking: only loan operations submits a booking, from OFFER_ACCEPTED, on the current version', () => {
  it('Supervisor tries to submit', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.ella, maria.id, bookingBody(maria.version));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expect(await storedCase(testApp, maria.id)).toEqual(before);
    expect(before).toMatchObject({ status: 'OFFER_ACCEPTED', bookings: 0 });
  });

  it('Loan officer tries to submit', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);

    const response = await postBooking(testApp, tokens.paolo, maria.id, bookingBody(maria.version));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
  });

  it('Booking a case that is not OFFER_ACCEPTED: BOOKING_FAILED at version 6, sending the current version 6', async () => {
    // The real path to BOOKING_FAILED: Ella's check while core banking (simulated) is in outage.
    const { before, response } = await mariaSubmitted();
    expect(resultOf(response).version).toBe(before.version + 1);
    testApp.app.get(SimulatedServiceFaults).setMode('core_banking', 'outage');
    const failed = await postCheck(testApp, tokens.ella, before.id, checkBody(5));
    expect(resultOf(failed)).toMatchObject({ status: 'BOOKING_FAILED', version: 6 });
    const stored = await storedCase(testApp, before.id);
    const booking = await storedBookings(testApp, before.id);

    const refused = await postBooking(testApp, tokens.marco, before.id, bookingBody(6, '100200300499'));

    expectProblem(refused, 409, 'INVALID_STATUS_TRANSITION');
    expect(await storedCase(testApp, before.id)).toEqual(stored);
    expect(stored).toMatchObject({ status: 'BOOKING_FAILED', version: 6, bookings: 1 });
    expect(await storedBookings(testApp, before.id)).toEqual(booking);
  });

  it('Submitting twice with different keys', async () => {
    const { before } = await mariaSubmitted(DESTINATION_F1);
    const afterFirst = await storedCase(testApp, before.id);
    expect(afterFirst).toMatchObject({ status: 'BOOKING_PENDING_CHECK', version: 5 });
    const booking = await storedBookings(testApp, before.id);

    const second = await postBooking(testApp, tokens.marco, before.id, bookingBody(5, '100200300499'));

    expectProblem(second, 409, 'INVALID_STATUS_TRANSITION');
    expect(await storedCase(testApp, before.id)).toEqual(afterFirst);
    const stored = await storedBookings(testApp, before.id);
    expect(stored).toEqual(booking);
    expect(stored.map((row) => row.destination_account)).toEqual([DESTINATION_F1]);
    expect(pendingCheckEntries(await readCase(testApp, tokens.marco, before.id))).toHaveLength(1);
  });

  it('Submit from a stale page: the old version 3 while the current version is 4', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    expect(maria.version).toBe(4);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(3));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    expect(await storedCase(testApp, maria.id)).toEqual(before);
    expect(before.bookings).toBe(0);
  });

  it('a version ahead of the current one is refused with CONCURRENT_UPDATE and nothing is stored', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version + 1));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });

  it.each([
    ['version 0', 0],
    ['a negative version', -1],
    ['a version sent as a string', '4'],
    ['a fractional version', 4.5],
  ])('%s is refused with 422 and a field error for version', async (_label, version) => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, { version, destinationAccount: DESTINATION_F1 });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'version');
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });

  it("a case outside loan operations' view (AUTO_APPROVED, no offer yet) is refused at the record with ROLE_NOT_ALLOWED and nothing is stored", async () => {
    const maria = await mariaAutoApprovedOnly(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version));

    expect(expectProblem(response, 403, 'ROLE_NOT_ALLOWED').detail).toMatch(/can't open this case at its current stage/);
    expect(await storedCase(testApp, maria.id)).toEqual(before);
    expect(before).toMatchObject({ status: 'AUTO_APPROVED', bookings: 0 });
  });

  it('Two submits at the same time: both pass their checks before either commits, exactly one is applied and the other is 409 CONCURRENT_UPDATE', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    expect(maria.version).toBe(4);
    const historyBefore = (await storedCase(testApp, maria.id)).history;
    const barrier = await holdApplicationRow(owner, maria.id);
    let responses: Awaited<ReturnType<typeof postBooking>>[];
    try {
      const first = postBooking(testApp, tokens.marco, maria.id, bookingBody(4, DESTINATION_F1));
      const second = postBooking(testApp, tokens.marco, maria.id, bookingBody(4, DESTINATION_F2));
      const parked = await barrier.untilBlocked(2);
      // Both requests are waiting to write, not still reading: no parked statement is a plain read.
      expect(parked.filter((statement) => /^\s*select\b/i.test(statement) && !/\bfor\s+(no\s+key\s+)?update\b/i.test(statement))).toEqual([]);
      await barrier.release();
      responses = await Promise.all([first, second]);
    } finally {
      await barrier.release();
    }

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const loser = responses.find((response) => response.status === 409)!;
    expectProblem(loser, 409, 'CONCURRENT_UPDATE');
    const stored = await storedCase(testApp, maria.id);
    expect(stored).toMatchObject({ status: 'BOOKING_PENDING_CHECK', version: 5, bookings: 1, history: historyBefore + 1 });
    expect(pendingCheckEntries(await readCase(testApp, tokens.marco, maria.id))).toHaveLength(1);
    const winner = responses.find((response) => response.status === 200)!;
    expect((await storedBookings(testApp, maria.id)).map((row) => row.destination_account)).toEqual([bookingOf(winner).destinationAccount]);
  });
});

// ===========================================================================
// loan-booking: Submitting a booking is idempotent
// ===========================================================================

describe('loan-booking: submitting a booking is idempotent', () => {
  it('Submit sent twice: the second is 200 with the original result and Idempotent-Replayed true, and nothing changes', async () => {
    const { before, key, response: first } = await mariaSubmitted();
    const stored = await storedCase(testApp, before.id);
    const booking = await storedBookings(testApp, before.id);
    const coreBefore = await coreSimRows(testApp);
    const expectNoServiceCall = watchServices();

    // The case is at version 5 now, so the body's version 4 is old: the replay answers from the key, not the case.
    const second = await postBooking(testApp, tokens.marco, before.id, bookingBody(before.version, DESTINATION_F1), key);

    expect(first.headers[REPLAYED]).toBeUndefined();
    expect(second.status).toBe(200);
    expect(second.headers[REPLAYED]).toBe('true');
    expect(second.body).toEqual(first.body);
    expect(await storedCase(testApp, before.id)).toEqual(stored);
    expect(await storedBookings(testApp, before.id)).toEqual(booking);
    expect(pendingCheckEntries(await readCase(testApp, tokens.marco, before.id))).toHaveLength(1);
    expectNoServiceCall();
    expect(await coreSimRows(testApp)).toEqual(coreBefore);
  });

  it('two sends of the same key and request at the same time store one booking and both answer 200, one of them a replay', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const key = randomUUID();

    const [a, b] = await Promise.all([
      postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version), key),
      postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version), key),
    ]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a, b].filter((response) => response.headers[REPLAYED] === 'true')).toHaveLength(1);
    expect(a.body).toEqual(b.body);
    expect(await storedCase(testApp, maria.id)).toMatchObject({ version: maria.version + 1, bookings: 1 });
    expect(pendingCheckEntries(await readCase(testApp, tokens.marco, maria.id))).toHaveLength(1);
  });

  it('Same key with another destination', async () => {
    const { before, key } = await mariaSubmitted('100200300401');
    const stored = await storedCase(testApp, before.id);

    const response = await postBooking(testApp, tokens.marco, before.id, bookingBody(before.version, '100200300499'), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    expect((await storedBookings(testApp, before.id)).map((row) => row.destination_account)).toEqual(['100200300401']);
    expect(await storedCase(testApp, before.id)).toEqual(stored);
  });

  it('Same submit key from another loan operations user', async () => {
    const { before, key } = await mariaSubmitted();
    const stored = await storedCase(testApp, before.id);

    const response = await postBooking(testApp, tokens.nina, before.id, bookingBody(before.version), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    expect(await storedCase(testApp, before.id)).toEqual(stored);
    const [booking] = await storedBookings(testApp, before.id);
    expect(booking?.maker_id).toBe(SEED_IDS.staff.marcoBautista);
    expect((await readCase(testApp, tokens.marco, before.id)).booking?.maker.displayName).toBe('Marco Bautista');
    expect(FIXTURE_STAFF.nina.role).toBe('loan_operations');
  });

  it.each([
    ['no Idempotency-Key header', null],
    ['an empty Idempotency-Key', ''],
    ['an Idempotency-Key that is not a UUID', 'not-a-uuid'],
    ['an Idempotency-Key that is a UUID with a suffix', `${randomUUID()}-x`],
  ])('Missing idempotency key on submit: %s is 422 with a field error for Idempotency-Key and nothing is stored', async (_label, key) => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version), key);

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });

  it('Same submit key used on another case', async () => {
    const { key } = await mariaSubmitted();
    const joel = await joelOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, joel.id);

    const response = await postBooking(testApp, tokens.marco, joel.id, bookingBody(joel.version, DESTINATION_F2), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    expect(await storedCase(testApp, joel.id)).toEqual(before);
    expect(before).toMatchObject({ status: 'OFFER_ACCEPTED', bookings: 0 });
  });

  it('a refused submit does not use up its key: the same key works once the cause is fixed', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const key = randomUUID();
    expectProblem(await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version, '123'), key), 422, 'VALIDATION_FAILED');

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version), key);

    expect(response.status).toBe(200);
    expect(response.headers[REPLAYED]).toBeUndefined();
  });
});

// ===========================================================================
// role-access: booking rows
// ===========================================================================

describe('role-access: the booking submit', () => {
  it.each([
    ['Paolo Tan (loan officer)', 'paolo'],
    ['Rina Aquino (approver)', 'rina'],
    ['Ella Reyes (loan operations supervisor)', 'ella'],
  ] as const)('Other staff roles cannot submit a booking: %s is 403 ROLE_NOT_ALLOWED and the case is unchanged', async (_label, who) => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens[who], maria.id, bookingBody(maria.version));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expect(await storedCase(testApp, maria.id)).toEqual(before);
    expect(before).toMatchObject({ status: 'OFFER_ACCEPTED', version: maria.version, bookings: 0 });
  });

  it.each([
    ['Paolo Tan', 'paolo', 403],
    ['Rina Aquino', 'rina', 403],
    ['Ben Castro', 'ben', 403],
    ['Marco Bautista', 'marco', 422],
    ['Ella Reyes', 'ella', 403],
    ['Nina Cruz', 'nina', 422],
    ['Lito Ramos', 'lito', 403],
    ['Leo Santiago (admin console)', 'leo', 403],
  ] as const)('Every role against every endpoint, POST /booking: %s gets %s', async (_label, who, expected) => {
    // A body with no destination: loan operations passes the role check and is stopped by validation, so no case is booked.
    // The two allowed roles (marco, nina) therefore get 422, not 2xx: same precedent as access.e2e's role matrix.
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await postBooking(testApp, tokens[who], maria.id, { version: maria.version });

    expect(response.status).toBe(expected);
    if (expected === 403) {
      const problem = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
      expect(problem.detail).toMatch(/cannot use this/);
    } else {
      expectProblem(response, 422, 'VALIDATION_FAILED');
    }
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });

  it('no session is 401 and nothing is stored', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);

    const response = await testApp
      .http()
      .post(apiPath(`/applications/${maria.id}/booking`))
      .set('Idempotency-Key', randomUUID())
      .send(bookingBody(maria.version));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    expect(await storedCase(testApp, maria.id)).toEqual(before);
  });

  it('a role refused at the endpoint learns nothing about the case: the answer holds no applicant name or destination', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);

    const response = await postBooking(testApp, tokens.paolo, maria.id, bookingBody(maria.version));

    expect(JSON.stringify(response.body)).not.toMatch(/Maria Santos|100200300401|booking_key/);
  });
});

// ===========================================================================
// application-lifecycle
// ===========================================================================

describe('application-lifecycle: the transition table and refused moves', () => {
  let lifecycle: ApplicationLifecycle;
  let appLogin: DataSource;

  beforeAll(() => {
    lifecycle = testApp.app.get(ApplicationLifecycle, { strict: false });
    appLogin = testApp.app.get(DataSource);
  });

  const staff = (role: Role) => ({ type: 'staff' as const, userId: SEED_IDS.staff.paoloTan, role });
  const system = { type: 'system' as const };

  async function insertApplication(status: string, version: number): Promise<string> {
    const rows: { id: string }[] = await owner.query(
      `INSERT INTO applications (tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id,
                                 amount, tenor_months, declared_monthly_income, verified_monthly_income, status,
                                 version, submission_key, submission_fingerprint, created_by)
       VALUES ($1, $2, $3, 'PL', $4, $5, 150000.00, 24, 85000.00, 85000.00, $6, $7,
               gen_random_uuid(), 'synthetic-fingerprint', $8)
       RETURNING id`,
      [SEED_IDS.tenant, PERSONAS.maria.applicantId, SEED_IDS.personalLoanV1, SEED_IDS.ruleSetV1, SEED_IDS.scorecardV1, status, version, SEED_IDS.staff.paoloTan],
    );
    return rows[0]!.id;
  }

  async function insertHistory(applicationId: string, sequence: number, from: string | null, to: string): Promise<void> {
    await owner.query(
      `INSERT INTO case_events (tenant_id, application_id, sequence, actor_type, actor_user_id, actor_role, from_status, to_status, reason)
       VALUES ($1, $2, $3, 'staff', $4, 'loan_officer', $5, $6, 'Synthetic history')`,
      [SEED_IDS.tenant, applicationId, sequence, SEED_IDS.staff.paoloTan, from, to],
    );
  }

  async function attemptMove(
    id: string,
    from: ApplicationStatus,
    to: string,
    actor: Parameters<ApplicationLifecycle['move']>[1]['actor'],
    expectedVersion: number,
  ): Promise<unknown> {
    try {
      await appLogin.transaction((manager) =>
        lifecycle.move(manager, {
          applicationId: id,
          tenantId: SEED_IDS.tenant,
          from,
          to: to as ApplicationStatus,
          actor,
          expectedVersion,
          reason: 'Synthetic move',
        }),
      );
    } catch (error) {
      return error;
    }
    throw new Error('Expected the move to be refused, but it was applied');
  }

  /** A case at `status` and `version` with two history entries, a refused move against it, and the proof that nothing moved. */
  async function expectRefused(
    status: ApplicationStatus,
    to: string,
    actor: Parameters<ApplicationLifecycle['move']>[1]['actor'],
    code: 'INVALID_STATUS_TRANSITION' | 'ROLE_NOT_ALLOWED',
  ): Promise<void> {
    const id = await insertApplication(status, 7);
    await insertHistory(id, 1, null, 'DRAFT');
    await insertHistory(id, 2, 'DRAFT', 'SUBMITTED');
    const before = await storedCase(testApp, id);

    const error = await attemptMove(id, status, to, actor, 7);

    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code });
    expect(await storedCase(testApp, id)).toEqual(before);
    expect(before).toMatchObject({ status, version: 7, history: 2 });
  }

  const SYSTEM = 'system' as const;
  const EXPECTED_TABLE: readonly (readonly [string | null, string, readonly string[] | 'system'])[] = [
    [null, 'DRAFT', ['loan_officer']],
    ['DRAFT', 'SUBMITTED', ['loan_officer']],
    ['SUBMITTED', 'AUTO_APPROVED', SYSTEM],
    ['SUBMITTED', 'AUTO_DECLINED', SYSTEM],
    ['SUBMITTED', 'REFERRED', SYSTEM],
    ['REFERRED', 'RECOMMENDED', ['loan_officer']],
    ['RECOMMENDED', 'APPROVED', ['approver']],
    ['RECOMMENDED', 'DECLINED', ['approver']],
    ['RECOMMENDED', 'REFERRED', ['approver']],
    ['AUTO_APPROVED', 'OFFER_ACCEPTED', ['loan_officer']],
    ['APPROVED', 'OFFER_ACCEPTED', ['loan_officer']],
    ['OFFER_ACCEPTED', 'BOOKING_PENDING_CHECK', ['loan_operations']],
    ['BOOKING_PENDING_CHECK', 'BOOKED', ['loan_operations_supervisor']],
    ['BOOKING_PENDING_CHECK', 'BOOKING_FAILED', ['loan_operations_supervisor']],
    ['BOOKING_FAILED', 'BOOKED', ['loan_operations']],
    ['BOOKED', 'DISBURSED', ['loan_operations', 'loan_operations_supervisor']],
  ];

  it('The transition table for this release: exactly these sixteen moves and the roles that make each', () => {
    const actual = APPLICATION_TRANSITIONS.map((row) => [row.from, row.to, row.actor === 'system' ? 'system' : [...row.actor].sort()] as const);
    const expected = EXPECTED_TABLE.map((row) => [row[0], row[1], row[2] === 'system' ? 'system' : [...row[2]].sort()] as const);

    expect(actual).toHaveLength(16);
    expect(new Set(actual.map((row) => `${row[0]}>${row[1]}`)).size).toBe(16);
    expect(actual).toEqual(expect.arrayContaining(expected));
  });

  it('A move that skips the lifecycle is refused: AUTO_APPROVED to BOOKED', async () => {
    await expectRefused('AUTO_APPROVED', 'BOOKED', staff(Role.LoanOperationsSupervisor), 'INVALID_STATUS_TRANSITION');
  });

  it('A move planned for a later release is refused for now: OFFER_ACCEPTED to WITHDRAWN', async () => {
    await expectRefused('OFFER_ACCEPTED', 'WITHDRAWN', staff(Role.LoanOfficer), 'INVALID_STATUS_TRANSITION');
  });

  it('A disbursed application cannot move: DISBURSED to BOOKED', async () => {
    await expectRefused('DISBURSED', 'BOOKED', staff(Role.LoanOperationsSupervisor), 'INVALID_STATUS_TRANSITION');
  });

  it('A failed booking cannot be disbursed directly: BOOKING_FAILED to DISBURSED', async () => {
    await expectRefused('BOOKING_FAILED', 'DISBURSED', staff(Role.LoanOperations), 'INVALID_STATUS_TRANSITION');
  });

  it('A finished application cannot be decided again: AUTO_DECLINED to REFERRED', async () => {
    await expectRefused('AUTO_DECLINED', 'REFERRED', system, 'INVALID_STATUS_TRANSITION');
  });

  it('A declined application cannot be approved: DECLINED to APPROVED', async () => {
    await expectRefused('DECLINED', 'APPROVED', staff(Role.Approver), 'INVALID_STATUS_TRANSITION');
  });

  it.each(['APPROVED', 'OFFER_ACCEPTED'])('A referred application cannot skip the approver: REFERRED to %s', async (target) => {
    await expectRefused('REFERRED', target, staff(Role.LoanOfficer), 'INVALID_STATUS_TRANSITION');
  });

  it('a move to the same status is refused: BOOKED to BOOKED', async () => {
    await expectRefused('BOOKED', 'BOOKED', staff(Role.LoanOperationsSupervisor), 'INVALID_STATUS_TRANSITION');
  });

  it('Staff user cannot make an automated-decision move: a loan officer moving SUBMITTED to AUTO_APPROVED', async () => {
    await expectRefused('SUBMITTED', 'AUTO_APPROVED', staff(Role.LoanOfficer), 'ROLE_NOT_ALLOWED');
  });

  it('Wrong staff role cannot create an application: an approver POSTing a new application is 403 ROLE_NOT_ALLOWED and no application exists', async () => {
    const response = await testApp
      .http()
      .post(apiPath('/applications'))
      .set(bearer(tokens.rina))
      .set('Idempotency-Key', randomUUID())
      .send({
        applicantId: PERSONAS.maria.applicantId,
        amount: PERSONAS.maria.amount,
        tenorMonths: PERSONAS.maria.tenorMonths,
        declaredMonthlyIncome: PERSONAS.maria.declaredMonthlyIncome,
        verifiedMonthlyIncome: PERSONAS.maria.verifiedMonthlyIncome,
        consents: ['credit_bureau_check', 'data_processing', 'terms_and_conditions'],
      });

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    const [count]: { n: number }[] = await owner.query('SELECT count(*)::int AS n FROM applications');
    expect(count?.n).toBe(0);
    const [events]: { n: number }[] = await owner.query('SELECT count(*)::int AS n FROM case_events');
    expect(events?.n).toBe(0);
  });

  it.each([
    ['BOOKED', 'Loan operations cannot check a booking'],
    ['BOOKING_FAILED', 'Loan operations cannot fail a booking'],
  ] as const)("move to %s: %s (Maria Santos's BOOKING_PENDING_CHECK case)", async (target, _scenario) => {
    const { before } = await mariaSubmitted();
    const stored = await storedCase(testApp, before.id);
    expect(stored).toMatchObject({ status: 'BOOKING_PENDING_CHECK', version: 5 });
    const marco = { type: 'staff' as const, userId: SEED_IDS.staff.marcoBautista, role: Role.LoanOperations };

    const error = await attemptMove(before.id, ApplicationStatus.BookingPendingCheck, target, marco, 5);

    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: 'ROLE_NOT_ALLOWED' });
    expect(await storedCase(testApp, before.id)).toEqual(stored);
  });

  it.each([
    ['the loan officer', Role.LoanOfficer],
    ['an approver', Role.Approver],
  ])('a move from OFFER_ACCEPTED to BOOKING_PENDING_CHECK by %s is refused with ROLE_NOT_ALLOWED', async (_label, role) => {
    await expectRefused('OFFER_ACCEPTED', 'BOOKING_PENDING_CHECK', staff(role), 'ROLE_NOT_ALLOWED');
  });

  it('the system cannot make the booking move either: it is a staff move', async () => {
    const id = await insertApplication('OFFER_ACCEPTED', 4);
    const before = await storedCase(testApp, id);

    const error = await attemptMove(id, ApplicationStatus.OfferAccepted, 'BOOKING_PENDING_CHECK', system, 4);

    // The lifecycle refuses a system actor with a plain Error (it has no HTTP code): an internal misuse, not a role refusal.
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ message: 'The system cannot make a move reserved for staff' });
    expect(await storedCase(testApp, id)).toEqual(before);
  });
});

describe('application-lifecycle: history is written with the move or not at all', () => {
  async function refuseAllCaseEventInserts(): Promise<void> {
    await owner.query(`
      CREATE OR REPLACE FUNCTION qa_refuse_case_events() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'synthetic history write failure';
      END;
      $$`);
    await owner.query('CREATE TRIGGER qa_refuse_case_events BEFORE INSERT ON case_events FOR EACH ROW EXECUTE FUNCTION qa_refuse_case_events()');
  }

  it('History write failure rolls back the move: a submit whose history entry cannot be written leaves status, version and bookings as they were', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const before = await storedCase(testApp, maria.id);
    await refuseAllCaseEventInserts();

    const response = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version));

    expectProblem(response, 500, 'INTERNAL_ERROR');
    expect(response.text).not.toMatch(/synthetic history write failure|case_events/);
    expect(await storedCase(testApp, maria.id)).toEqual(before);
    expect(before).toMatchObject({ status: 'OFFER_ACCEPTED', version: maria.version, bookings: 0 });
  });

  it('after a history write failure the same submit, with the same key, succeeds once history can be written', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);
    const key = randomUUID();
    await refuseAllCaseEventInserts();
    expect((await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version), key)).status).toBe(500);
    await dropHistoryFailure();

    const retried = await postBooking(testApp, tokens.marco, maria.id, bookingBody(maria.version), key);

    expect(retried.status).toBe(200);
    expect(retried.headers[REPLAYED]).toBeUndefined();
    expect(await storedCase(testApp, maria.id)).toMatchObject({ status: 'BOOKING_PENDING_CHECK', version: maria.version + 1, bookings: 1 });
  });

  it.each([
    ['INVALID_STATUS_TRANSITION', 409],
    ['ROLE_NOT_ALLOWED', 403],
    ['CONCURRENT_UPDATE', 409],
  ] as const)('Refused move leaves no history: a submit refused with %s adds no entry and changes no entry', async (code, status) => {
    const { before } = await mariaSubmitted();
    const detailBefore = await readCase(testApp, tokens.marco, before.id);
    const attempt = {
      INVALID_STATUS_TRANSITION: () => postBooking(testApp, tokens.marco, before.id, bookingBody(detailBefore.version)),
      ROLE_NOT_ALLOWED: () => postBooking(testApp, tokens.ella, before.id, bookingBody(detailBefore.version)),
      CONCURRENT_UPDATE: () => postBooking(testApp, tokens.marco, before.id, bookingBody(detailBefore.version - 1)),
    }[code];

    const response = await attempt();

    expectProblem(response, status, code);
    const detailAfter = await readCase(testApp, tokens.marco, before.id);
    expect(detailAfter.history).toEqual(detailBefore.history);
    expect(detailAfter.version).toBe(detailBefore.version);
    expect(detailAfter.status).toBe(detailBefore.status);
  });
});

async function dropHistoryFailure(): Promise<void> {
  await owner.query('DROP TRIGGER IF EXISTS qa_refuse_case_events ON case_events');
}
