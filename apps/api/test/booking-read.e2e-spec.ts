import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import {
  type ApplicationDetail,
  type BookingActionResult,
  type BookingAttemptView,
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
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { PERSONAS, resetApplications } from './support/applications';
import {
  type BookingTokens,
  bookingBody,
  checkBody,
  DESTINATION_F1,
  DESTINATION_F2,
  joelOfferAccepted,
  listBookingExceptions,
  listRows,
  mariaOfferAccepted,
  postBooking,
  postBookingRetry,
  postCheck,
  postPayoutRetry,
  readCase,
  referredOfferAccepted,
  exceptionOf,
  rowFor,
  signInEveryoneWithFixtures,
  storedCase,
} from './support/booking-support';
import { apiPath } from './support/api-paths';
import { setClockTo } from './support/core-sim';
import { expectProblem } from './support/problem';
import { bearer, setUserRole } from './support/tokens';
import { createTestApp, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/**
 * Task 7.3: the read side of loan-disbursement (AIM-8) and of loan-booking (AIM-7), through the HTTP API and the
 * simulated core banking and disbursement services: `GET /applications/:id` (the disbursement, `loanAccount`,
 * `recordsAgree`, the `actions` flags) and `GET /applications?view=booking-exceptions`.
 *
 * Already asserted in booking-check.e2e-spec.ts and not repeated here: the F1 and F2 disbursement figures read by
 * Marco after the check ("a following read shows the disbursement", "Amounts are decimal strings"), the loan account
 * number and "Simulated core banking" label on a BOOKED case, `loanAccount` null on a BOOKING_FAILED case, and a payout
 * mismatch leaving `disbursement` null with `retryDisbursement` false. The exceptions-list lines inside the retry
 * Scenarios live next to those Scenarios in booking-retry.e2e-spec.ts.
 *
 * Test doubles wrap the port the API itself uses (jest.spyOn on the adapter): they call the real simulated service and
 * change what comes back. Faults are set through SimulatedServiceFaults, the existing test hook. The service timeout is
 * 2 seconds, as the timeout Scenarios state. A booking-exceptions row is read through `exceptionOf`: the spec fixes the
 * wording and the cause, and the API carries them as `bookingException.label` and `bookingException.cause.text`.
 */
const SERVICE_TIMEOUT_MS = 2000;
const ACCOUNT_NUMBER = /^SIM-LA-\d{6}$/;
const PAYOUT_REFERENCE = /^SIM-DB-\d{6}$/;
const NOT_YET_DISBURSED = 'Booked, not yet disbursed';
const PAYOUT_NOT_STARTED = 'Booked, payout not started';
const BOOKING_FAILED_LABEL = 'Booking failed';
const AGREES = { agrees: true, differingFields: [], text: 'Agrees' };
const DESTINATION_OTHER_1 = '100200300403';
const DESTINATION_OTHER_2 = '100200300404';
const { nico, liza } = PERSONAS;

let testApp: TestApp;
let tokens: BookingTokens;
let faults: SimulatedServiceFaults;

beforeAll(async () => {
  testApp = await createTestApp({ env: { SIM_SERVICE_TIMEOUT_MS: String(SERVICE_TIMEOUT_MS) } });
  await resetAndSeed(testApp.app);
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
// Set-up: bookings submitted by Marco Bautista, then driven through the HTTP API
// ---------------------------------------------------------------------------

interface Pending {
  readonly id: string;
  readonly version: number;
  readonly destination: string;
  readonly offer: NonNullable<ApplicationDetail['offer']>;
}

async function submitted(accepted: ApplicationDetail, destination: string, as: BookingTokens = tokens): Promise<Pending> {
  const response = await postBooking(testApp, as.marco, accepted.id, bookingBody(accepted.version, destination));
  expect(response.status).toBe(200);
  const result = response.body as BookingActionResult;
  expect(result.status).toBe('BOOKING_PENDING_CHECK');
  return { id: accepted.id, version: result.version, destination, offer: accepted.offer! };
}

/** Maria Santos (F1): BOOKING_PENDING_CHECK at version 5. */
async function mariaPending(): Promise<Pending> {
  return submitted(await mariaOfferAccepted(testApp, tokens), DESTINATION_F1);
}

/** Joel Reyes (F2, counter-offer of 120000.00 over 36 months): BOOKING_PENDING_CHECK at version 7. */
async function joelPending(): Promise<Pending> {
  return submitted(await joelOfferAccepted(testApp, tokens), DESTINATION_F2);
}

/** Another referred case, so a list has a case in every status next to Maria Santos's and Joel Reyes's. */
async function otherPending(persona: typeof nico, destination: string): Promise<Pending> {
  return submitted(await referredOfferAccepted(testApp, tokens, persona), destination);
}

const resultOf = (response: { body: unknown }): BookingActionResult => response.body as BookingActionResult;
const attemptsOf = (response: { body: unknown }): readonly BookingAttemptView[] => resultOf(response).outcome as readonly BookingAttemptView[];
const payoutAttemptsOf = (detail: ApplicationDetail): BookingAttemptView[] =>
  (detail.booking?.attempts ?? []).filter((attempt) => attempt.kind === 'disburse');

/** Ella's check with everything normal: the case is DISBURSED. */
async function disbursedBy(pending: Pending): Promise<void> {
  const response = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version));
  expect(resultOf(response).status).toBe('DISBURSED');
}

/** Ella's check while the core is in outage: BOOKING_FAILED, cause unavailable (outage). Returns the version. */
async function failedByCoreOutage(pending: Pending): Promise<number> {
  faults.setMode('core_banking', 'outage');
  const response = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version));
  faults.setMode('core_banking', 'normal');
  expect(resultOf(response).status).toBe('BOOKING_FAILED');
  return resultOf(response).version;
}

/** Ella's check while the core is in timeout: BOOKING_FAILED, cause unavailable (timeout). */
async function failedByCoreTimeout(pending: Pending): Promise<number> {
  faults.setMode('core_banking', 'timeout');
  const response = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version));
  faults.setMode('core_banking', 'normal');
  expect(resultOf(response).status).toBe('BOOKING_FAILED');
  expect(attemptsOf(response).at(-1)).toMatchObject({ outcome: 'unavailable', unavailableCause: 'timeout' });
  return resultOf(response).version;
}

/** Ella's check while the disbursement service is in outage: BOOKED, one failed payout attempt. Returns the version. */
async function bookedAfterPayoutOutage(pending: Pending): Promise<number> {
  faults.setMode('disbursement', 'outage');
  const response = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version));
  faults.setMode('disbursement', 'normal');
  expect(resultOf(response).status).toBe('BOOKED');
  return resultOf(response).version;
}

/** A test fixture stops Ella's check after the booking committed: BOOKED at version 6 with no payout attempt. */
async function bookedPayoutNotStarted(pending: Pending): Promise<number> {
  const payout = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
  jest.spyOn(payout, 'disburse').mockRejectedValueOnce(new Error('test fixture: the request stopped after the booking committed'));
  const stopped = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version));
  expect(stopped.status).toBe(500);
  const stored = await storedCase(testApp, pending.id);
  expect(stored.status).toBe('BOOKED');
  return stored.version;
}

/** The loan account number is read from the account the core returned, so a case already booked in the core is refused as ALREADY_BOOKED. */
async function failedByAlreadyBooked(pending: Pending, borrowerReference: string): Promise<void> {
  const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
  await core.createLoanAccount({
    tenantId: SEED_IDS.tenant,
    idempotencyKey: randomUUID(),
    externalReference: pending.id,
    borrowerReference,
    principal: pending.offer.amount,
    tenorMonths: pending.offer.tenorMonths,
    monthlyAddOnRatePercent: pending.offer.monthlyAddOnRatePercent,
    processingFeeRatePercent: pending.offer.processingFeeRatePercent,
  });
  const response = await postCheck(testApp, tokens.ella, pending.id, checkBody(pending.version));
  expect(resultOf(response).status).toBe('BOOKING_FAILED');
  expect(attemptsOf(response).at(-1)).toMatchObject({ outcome: 'rejected', rejectionCode: 'ALREADY_BOOKED' });
}

/** A test double of the disbursement adapter: the real service pays, and `change` alters what comes back. */
function payoutReturns(change: (payout: Disbursement) => Disbursement): void {
  const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
  const original = service.disburse.bind(service);
  jest.spyOn(service, 'disburse').mockImplementation(async (request, options) => change(await original(request, options)));
}

/** A test double of the core's read: the real simulated core answers, and `change` alters the account that comes back. */
function accountReadReturns(change: (account: LoanAccount) => LoanAccount): void {
  const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
  const original = core.findLoanAccount.bind(core);
  jest.spyOn(core, 'findLoanAccount').mockImplementation(async (query, options) => {
    const account = await original(query, options);
    return account === null ? null : change(account);
  });
}

/** The account with one line's principal part moved by one centavo. */
function withLineOff(instalmentNumber: number, part: 'principalPart' | 'interestPart'): (account: LoanAccount) => LoanAccount {
  return (account) => ({
    ...account,
    schedule: account.schedule.map((line) => {
      if (line.instalmentNumber !== instalmentNumber) return line;
      const centavos = BigInt(line[part].replace('.', '')) + BigInt(1);
      const digits = centavos.toString().padStart(3, '0');
      return { ...line, [part]: `${digits.slice(0, -2)}.${digits.slice(-2)}` };
    }),
  });
}

const centavos = (value: string): bigint => BigInt(value.replace('.', ''));

async function timed<T>(call: Promise<T>): Promise<{ response: T; elapsedMs: number }> {
  const started = Date.now();
  const response = await call;
  return { response, elapsedMs: Date.now() - started };
}

function expectAboutTwoSeconds(elapsedMs: number): void {
  expect(elapsedMs).toBeGreaterThanOrEqual(SERVICE_TIMEOUT_MS - 100);
  expect(elapsedMs).toBeLessThan(SERVICE_TIMEOUT_MS * 3);
}

const idsOf = (rows: readonly Record<string, unknown>[]): string[] => rows.map((row) => String(row.id)).sort();

// ===========================================================================
// loan-disbursement: The case page shows the disbursement (API part)
// ===========================================================================

describe('loan-disbursement: the case page shows the disbursement', () => {
  it('F1 disbursement panel (API fields): reference, net amount, fee, synthetic destination, time and the Simulated label', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.disbursement).toMatchObject({
      netAmount: '147000.00',
      processingFeeDeducted: '3000.00',
      destinationAccount: '100200300401',
      provider: 'Simulated disbursement',
      simulated: true,
    });
    expect(read.disbursement?.reference).toMatch(PAYOUT_REFERENCE);
    expect(Number.isNaN(Date.parse(read.disbursement!.disbursedAt))).toBe(false);
    expect(read.loanAccount).toMatchObject({ status: 'available', account: { accountNumber: read.disbursement!.accountNumber } });
    expect(read.disbursement?.accountNumber).toMatch(ACCOUNT_NUMBER);
  });

  it('F2 disbursement panel (API fields), read by Ella Reyes', async () => {
    const joel = await joelPending();
    await disbursedBy(joel);

    const read = await readCase(testApp, tokens.ella, joel.id);

    expect(read.disbursement).toMatchObject({
      netAmount: '117600.00',
      processingFeeDeducted: '2400.00',
      destinationAccount: '100200300402',
      provider: 'Simulated disbursement',
      simulated: true,
    });
    expect(read.disbursement?.reference).toMatch(PAYOUT_REFERENCE);
  });

  it('Net amount and fee are shown (API part): the net amount plus the fee deducted is the account principal, to the centavo', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.disbursement?.netAmount).toBe('147000.00');
    expect(read.disbursement?.processingFeeDeducted).toBe('3000.00');
    expect(read.loanAccount?.status).toBe('available');
    const principal = read.loanAccount?.status === 'available' ? read.loanAccount.account.principal : '';
    expect(centavos(read.disbursement!.netAmount) + centavos(read.disbursement!.processingFeeDeducted)).toBe(centavos(principal));
  });

  it('F2 schedule on the case read: line 36 falls due three years after the booking day and carries the rounding remainder to the centavo', async () => {
    const joel = await joelPending();
    await disbursedBy(joel);

    const read = await readCase(testApp, tokens.marco, joel.id);

    expect(read.loanAccount?.status).toBe('available');
    const account = read.loanAccount?.status === 'available' ? read.loanAccount.account : undefined;
    // The test clock reads 2026-11-27, so the booking day's schedule runs from that value date.
    expect(account?.valueDate).toBe('2026-11-27');
    expect(account?.schedule).toHaveLength(36);
    expect(account?.schedule.find((line) => line.instalmentNumber === 36)).toEqual({
      instalmentNumber: 36,
      dueDate: '2029-11-27',
      instalment: '5253.45',
      principalPart: '3333.45',
      interestPart: '1920.00',
    });
  });

  it('F1 schedule on the case read: an instalment of 8050.00 is a principal part of 6250.00 plus an interest part of 1800.00', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);

    const read = await readCase(testApp, tokens.marco, maria.id);

    const account = read.loanAccount?.status === 'available' ? read.loanAccount.account : undefined;
    expect(account?.schedule).toHaveLength(24);
    const line = account?.schedule.find((candidate) => candidate.instalmentNumber === 12);
    expect(line).toMatchObject({ instalment: '8050.00', principalPart: '6250.00', interestPart: '1800.00' });
    expect(centavos(line!.principalPart) + centavos(line!.interestPart)).toBe(centavos(line!.instalment));
  });

  it('a case that has not been paid out shows no disbursement and lists its payout attempts with their cause', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.status).toBe('BOOKED');
    expect(read.disbursement).toBeNull();
    expect(payoutAttemptsOf(read)).toHaveLength(1);
    expect(payoutAttemptsOf(read)[0]).toMatchObject({ outcome: 'unavailable', unavailableCause: 'outage' });
    expect(Number.isNaN(Date.parse(payoutAttemptsOf(read)[0]!.createdAt))).toBe(false);
  });
});

// ===========================================================================
// loan-disbursement: The case page shows the loan account when the core cannot be read (API part)
// ===========================================================================

describe('loan-disbursement: the case page when the core cannot be read', () => {
  it('Core unavailable when the page loads (API part): 200 with the case, its booking and its disbursement, and no account figures', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);
    const accountNumber = (await readCase(testApp, tokens.marco, maria.id)).disbursement!.accountNumber;
    faults.setMode('core_banking', 'outage');

    const response = await testApp.http().get(apiPath(`/applications/${maria.id}`)).set(bearer(tokens.marco));

    expect(response.status).toBe(200);
    const read = response.body as ApplicationDetail;
    expect(read).toMatchObject({ id: maria.id, status: 'DISBURSED' });
    expect(read.booking?.destinationAccount).toBe('100200300401');
    expect(read.disbursement).toMatchObject({ netAmount: '147000.00', processingFeeDeducted: '3000.00' });
    expect(read.loanAccount).toEqual({ status: 'unavailable', cause: 'outage', accountNumber });
    expect(accountNumber).toMatch(ACCOUNT_NUMBER);
  });

  it('Core times out when the page loads (API part): 200 after about 2 seconds with cause timeout and the booked account number', async () => {
    const joel = await joelPending();
    await disbursedBy(joel);
    const accountNumber = (await readCase(testApp, tokens.ella, joel.id)).disbursement!.accountNumber;
    faults.setMode('core_banking', 'timeout');

    const { response, elapsedMs } = await timed(
      Promise.resolve(testApp.http().get(apiPath(`/applications/${joel.id}`)).set(bearer(tokens.ella))),
    );

    expect(response.status).toBe(200);
    expectAboutTwoSeconds(elapsedMs);
    const read = response.body as ApplicationDetail;
    expect(read.status).toBe('DISBURSED');
    expect(read.disbursement).toMatchObject({ netAmount: '117600.00', processingFeeDeducted: '2400.00' });
    expect(read.loanAccount).toEqual({ status: 'unavailable', cause: 'timeout', accountNumber });
  });

  it('Core holds no record of the booked account: 200 with the case, and the account unavailable with cause not_found (not a 500)', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);
    const accountNumber = (await readCase(testApp, tokens.marco, maria.id)).disbursement!.accountNumber;
    jest.spyOn(testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT), 'findLoanAccount').mockResolvedValue(null);

    const response = await testApp.http().get(apiPath(`/applications/${maria.id}`)).set(bearer(tokens.marco));

    expect(response.status).toBe(200);
    const read = response.body as ApplicationDetail;
    expect(read).toMatchObject({ id: maria.id, status: 'DISBURSED' });
    expect(read.disbursement).toMatchObject({ accountNumber });
    expect(read.loanAccount).toEqual({ status: 'unavailable', cause: 'not_found', accountNumber });
    expect(read.recordsAgree?.offerAndLoanAccount).toBeNull();
  });

  it('with the core unreadable, the offer-and-account comparison is not made and is not reported as agreeing', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);
    faults.setMode('core_banking', 'outage');

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.recordsAgree?.offerAndLoanAccount).toBeNull();
    expect(read.recordsAgree?.decisionAndOffer).toMatchObject(AGREES);
  });
});

// ===========================================================================
// loan-disbursement: The case page shows whether the records agree (API part)
// ===========================================================================

describe('loan-disbursement: the case page shows whether the records agree', () => {
  it('F1 records agree: decision and offer, offer and loan account, and payout and loan account all read Agrees', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.recordsAgree).toEqual({
      decisionAndOffer: AGREES,
      offerAndLoanAccount: AGREES,
      payoutAndLoanAccount: AGREES,
    });
  });

  it('F2 records agree, every schedule line included: the counter-offer of 120000.00 over 36 months agrees on all three comparisons', async () => {
    const joel = await joelPending();
    await disbursedBy(joel);

    const read = await readCase(testApp, tokens.marco, joel.id);

    expect(read.recordsAgree).toEqual({
      decisionAndOffer: AGREES,
      offerAndLoanAccount: AGREES,
      payoutAndLoanAccount: AGREES,
    });
    expect(read.loanAccount?.status === 'available' && read.loanAccount.account.schedule).toHaveLength(36);
  });

  it.each([
    [1, 'principalPart', 'instalment 1, principal part'],
    [18, 'interestPart', 'instalment 18, interest part'],
    [36, 'principalPart', 'instalment 36, principal part'],
  ] as const)(
    'F2 records agree, every schedule line included: a centavo off on line %s (%s) is named, so the comparison covers it',
    async (line, part, wording) => {
      const joel = await joelPending();
      await disbursedBy(joel);
      accountReadReturns(withLineOff(line, part));

      const read = await readCase(testApp, tokens.marco, joel.id);

      expect(read.recordsAgree?.offerAndLoanAccount).toEqual({
        agrees: false,
        differingFields: [scheduleMismatchField(line, part)],
        text: `Differs: ${wording}`,
      });
      expect(read.recordsAgree?.decisionAndOffer).toMatchObject(AGREES);
      expect(read.recordsAgree?.payoutAndLoanAccount).toMatchObject(AGREES);
    },
  );

  it('a money figure one centavo off in the account is named in the offer-and-account comparison', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);
    accountReadReturns((account) => ({ ...account, interest: '43200.01' }));

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.recordsAgree?.offerAndLoanAccount).toEqual({ agrees: false, differingFields: ['interest'], text: 'Differs: interest' });
  });

  it('Payout that differs is shown: the payout and loan account comparison reads "Differs: amount" and the other two read Agrees', async () => {
    const maria = await mariaPending();
    payoutReturns((payout) => ({ ...payout, amount: '147000.01' }));
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(resultOf(checked).status).toBe('BOOKED');

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.status).toBe('BOOKED');
    expect(read.recordsAgree).toEqual({
      decisionAndOffer: AGREES,
      offerAndLoanAccount: AGREES,
      payoutAndLoanAccount: { agrees: false, differingFields: ['amount'], text: 'Differs: amount' },
    });
  });

  it('Dates are not compared: an offer quoted on 14 Dec and a loan booked with value date 15 Dec still read Agrees', async () => {
    const original = testApp.clock.now().toISOString();
    try {
      setClockTo(testApp.clock, '2026-12-14T02:00:00Z');
      const onThe14th = await signInAgain();
      const accepted = await joelOfferAccepted(testApp, onThe14th);
      expect(accepted.offer?.valueDate).toBe('2026-12-14');
      const pending = await submitted(accepted, DESTINATION_F2, onThe14th);
      setClockTo(testApp.clock, '2026-12-15T02:00:00Z');
      const onThe15th = await signInAgain();
      const checked = await postCheck(testApp, onThe15th.ella, pending.id, checkBody(pending.version));
      expect(resultOf(checked).status).toBe('DISBURSED');

      const read = await readCase(testApp, onThe15th.ella, pending.id);

      expect(read.loanAccount).toMatchObject({ status: 'available', account: { valueDate: '2026-12-15', maturityDate: '2029-12-15' } });
      expect(read.offer?.valueDate).toBe('2026-12-14');
      expect(read.recordsAgree?.offerAndLoanAccount).toMatchObject(AGREES);
    } finally {
      setClockTo(testApp.clock, original);
    }
  });

  it.each([
    ['BOOKING_PENDING_CHECK', async () => (await mariaPending()).id],
    [
      'BOOKING_FAILED',
      async () => {
        const maria = await mariaPending();
        await failedByCoreOutage(maria);
        return maria.id;
      },
    ],
  ])('a %s case has no recordsAgree', async (_status, place) => {
    const id = await place();

    const read = await readCase(testApp, tokens.marco, id);

    expect(read.recordsAgree).toBeNull();
  });
});

/** A fresh session for each user the date test acts as, at the current (fake) time. */
async function signInAgain(): Promise<BookingTokens> {
  const fresh: Record<string, string> = { ...tokens };
  for (const key of ['paolo', 'rina', 'marco', 'ella'] as const) {
    testApp.clock.advanceSeconds(61);
    fresh[key] = (await signIn(testApp, STAFF[key].email, STAFF[key].console)).accessToken;
  }
  return fresh as BookingTokens;
}

// ===========================================================================
// loan-disbursement: Booked cases without a payout are booking exceptions
// ===========================================================================

describe('loan-disbursement: booked cases without a payout are booking exceptions, worded the same everywhere', () => {
  it.each([
    ['Marco Bautista', 'marco'],
    ['Ella Reyes', 'ella'],
  ] as const)('Failed payout in the booking exceptions view: %s lists Maria Santos shown as "Booked, not yet disbursed" with the cause', async (_name, who) => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);

    const response = await listBookingExceptions(testApp, tokens[who]);

    const row = rowFor(listRows(response), maria.id);
    expect(row).toBeDefined();
    expect(row?.status).toBe('BOOKED');
    expect(exceptionOf(row)).toMatchObject({ label: NOT_YET_DISBURSED, cause: 'outage' });
  });

  it('Disbursed case leaves the exceptions view: a payout retry that disburses it removes it from the list', async () => {
    const maria = await mariaPending();
    const version = await bookedAfterPayoutOutage(maria);
    expect(rowFor(listRows(await listBookingExceptions(testApp, tokens.marco)), maria.id)).toBeDefined();

    const retried = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(version));

    expect(resultOf(retried).status).toBe('DISBURSED');
    expect(rowFor(listRows(await listBookingExceptions(testApp, tokens.marco)), maria.id)).toBeUndefined();
    expect(rowFor(listRows(await listBookingExceptions(testApp, tokens.ella)), maria.id)).toBeUndefined();
  });

  it('a case disbursed by the check itself is never listed', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);

    const response = await listBookingExceptions(testApp, tokens.marco);

    expect(listRows(response)).toEqual([]);
  });

  it('a payout the service refused reads "Booked, not yet disbursed" on the list, with its code', async () => {
    const maria = await mariaPending();
    const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
    jest.spyOn(service, 'disburse').mockRejectedValue(new ServiceRejectedError('disbursement', 'ALREADY_DISBURSED'));
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(resultOf(checked).status).toBe('BOOKED');

    const row = rowFor(listRows(await listBookingExceptions(testApp, tokens.marco)), maria.id);

    expect(exceptionOf(row)).toMatchObject({ label: NOT_YET_DISBURSED, cause: 'rejected (ALREADY_DISBURSED)' });
  });
});

// ===========================================================================
// loan-booking: Loan operations finds failed bookings in the booking exceptions list
// ===========================================================================

describe('loan-booking: loan operations finds failed bookings in the booking exceptions list', () => {
  /** Maria BOOKING_FAILED (timeout), Joel BOOKING_FAILED (rejected ALREADY_BOOKED), Nico BOOKING_PENDING_CHECK, Liza DISBURSED. */
  async function theSameCases(): Promise<{ maria: Pending; joel: Pending; waiting: Pending; done: Pending }> {
    const maria = await mariaPending();
    await failedByCoreTimeout(maria);
    const joel = await joelPending();
    await failedByAlreadyBooked(joel, SEED_IDS.applicants.joelReyes);
    const waiting = await otherPending(nico, DESTINATION_OTHER_1);
    const done = await otherPending(liza, DESTINATION_OTHER_2);
    await disbursedBy(done);
    expect((await storedCase(testApp, waiting.id)).status).toBe('BOOKING_PENDING_CHECK');
    expect((await storedCase(testApp, done.id)).status).toBe('DISBURSED');
    return { maria, joel, waiting, done };
  }

  it("Marco's booking exceptions: exactly Maria Santos's and Joel Reyes's cases, each BOOKING_FAILED with its cause", async () => {
    const { maria, joel } = await theSameCases();

    const response = await listBookingExceptions(testApp, tokens.marco);

    const rows = listRows(response);
    expect(idsOf(rows)).toEqual([maria.id, joel.id].sort());
    expect(rowFor(rows, maria.id)?.status).toBe('BOOKING_FAILED');
    expect(rowFor(rows, joel.id)?.status).toBe('BOOKING_FAILED');
    expect(exceptionOf(rowFor(rows, maria.id))).toMatchObject({ label: BOOKING_FAILED_LABEL, cause: 'timeout' });
    expect(exceptionOf(rowFor(rows, joel.id))).toMatchObject({ label: BOOKING_FAILED_LABEL, cause: 'rejected (ALREADY_BOOKED)' });
  });

  it('The supervisor sees the same list', async () => {
    const { maria, joel } = await theSameCases();

    const forMarco = listRows(await listBookingExceptions(testApp, tokens.marco));
    const forElla = listRows(await listBookingExceptions(testApp, tokens.ella));

    expect(idsOf(forElla)).toEqual([maria.id, joel.id].sort());
    expect(forElla).toEqual(forMarco);
  });

  it('An approver sees none: 200 with an empty list', async () => {
    await theSameCases();

    const response = await listBookingExceptions(testApp, tokens.rina);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('A loan officer sees the same rows through the API: Paolo Tan gets the rows Marco gets', async () => {
    const { maria, joel } = await theSameCases();

    const forMarco = listRows(await listBookingExceptions(testApp, tokens.marco));
    const response = await listBookingExceptions(testApp, tokens.paolo);

    expect(response.status).toBe(200);
    const forPaolo = listRows(response);
    expect(idsOf(forPaolo)).toEqual([maria.id, joel.id].sort());
    expect(forPaolo).toEqual(forMarco);
  });

  it('Booked cases in the exceptions tab (API part): the three rows carry their own wording, and the BOOKING_FAILED row is not worded as a booked case', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);
    const joel = await joelPending();
    await bookedPayoutNotStarted(joel);
    jest.restoreAllMocks();
    const other = await otherPending(nico, DESTINATION_OTHER_1);
    await failedByCoreTimeout(other);

    const response = await listBookingExceptions(testApp, tokens.marco);

    const rows = listRows(response);
    expect(idsOf(rows)).toEqual([maria.id, joel.id, other.id].sort());
    expect(exceptionOf(rowFor(rows, maria.id))).toMatchObject({ label: NOT_YET_DISBURSED, cause: 'outage' });
    expect(exceptionOf(rowFor(rows, joel.id))).toMatchObject({ label: PAYOUT_NOT_STARTED, cause: null });
    expect(exceptionOf(rowFor(rows, other.id))).toMatchObject({ label: BOOKING_FAILED_LABEL, cause: 'timeout' });
  });

  it('a booking exceptions list with no exception is 200 with an empty list', async () => {
    await mariaPending();

    const response = await listBookingExceptions(testApp, tokens.marco);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('a case still waiting for its check and an OFFER_ACCEPTED case are not exceptions', async () => {
    await mariaPending();
    const accepted = await referredOfferAccepted(testApp, tokens, nico);
    expect(accepted.status).toBe('OFFER_ACCEPTED');

    const response = await listBookingExceptions(testApp, tokens.ella);

    expect(listRows(response)).toEqual([]);
  });

  it('a view the API does not know is refused as VALIDATION_FAILED and lists nothing', async () => {
    const response = await testApp.http().get(`${apiPath('/applications')}?view=everything`).set(bearer(tokens.marco));

    expectProblem(response, 422, 'VALIDATION_FAILED');
  });

  it('a request with no session is 401 and lists nothing', async () => {
    const response = await testApp.http().get(`${apiPath('/applications')}?view=booking-exceptions`);

    expect(response.status).toBe(401);
  });
});

// ===========================================================================
// The retry flags on GET /applications/:id
// ===========================================================================

describe('actions.retryBooking and actions.retryDisbursement', () => {
  const flags = async (who: keyof BookingTokens, id: string): Promise<{ retryBooking: boolean; retryDisbursement: boolean }> => {
    const { actions } = await readCase(testApp, tokens[who], id);
    return { retryBooking: actions.retryBooking, retryDisbursement: actions.retryDisbursement };
  };

  it.each(['marco', 'nina'] as const)('retryBooking is true for %s (loan operations) on a BOOKING_FAILED case whose latest book attempt is unavailable', async (who) => {
    const maria = await mariaPending();
    await failedByCoreOutage(maria);

    expect(await flags(who, maria.id)).toEqual({ retryBooking: true, retryDisbursement: false });
  });

  it('retryBooking is false for the loan operations supervisor on a BOOKING_FAILED case whose latest book attempt is unavailable', async () => {
    const maria = await mariaPending();
    await failedByCoreOutage(maria);

    expect((await flags('ella', maria.id)).retryBooking).toBe(false);
  });

  it('retryBooking stays true after a retry that fails as unavailable again', async () => {
    const maria = await mariaPending();
    const version = await failedByCoreOutage(maria);
    faults.setMode('core_banking', 'outage');
    const retried = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(version));
    expect(resultOf(retried).status).toBe('BOOKING_FAILED');

    expect((await flags('marco', maria.id)).retryBooking).toBe(true);
  });

  it('retryBooking is false when the latest book attempt was rejected', async () => {
    const maria = await mariaPending();
    const version = await failedByCoreOutage(maria);
    const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
    jest.spyOn(core, 'createLoanAccount').mockRejectedValue(new ServiceRejectedError('core_banking', 'INVALID_REQUEST'));
    const retried = await postBookingRetry(testApp, tokens.marco, maria.id, checkBody(version));
    expect(attemptsOf(retried)[0]).toMatchObject({ outcome: 'rejected' });

    expect(await flags('marco', maria.id)).toEqual({ retryBooking: false, retryDisbursement: false });
  });

  it('retryBooking is false when the latest book attempt was a mismatch', async () => {
    const maria = await mariaPending();
    const core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
    const original = core.createLoanAccount.bind(core);
    jest.spyOn(core, 'createLoanAccount').mockImplementation(async (request, options) => ({ ...(await original(request, options)), interest: '43200.01' }));
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(attemptsOf(checked).at(-1)).toMatchObject({ outcome: 'mismatch' });

    expect(await flags('marco', maria.id)).toEqual({ retryBooking: false, retryDisbursement: false });
  });

  it('both flags are false on a BOOKING_PENDING_CHECK case, for loan operations and the supervisor', async () => {
    const maria = await mariaPending();

    expect(await flags('marco', maria.id)).toEqual({ retryBooking: false, retryDisbursement: false });
    expect(await flags('ella', maria.id)).toEqual({ retryBooking: false, retryDisbursement: false });
  });

  it('both flags are false on a DISBURSED case', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);

    expect(await flags('marco', maria.id)).toEqual({ retryBooking: false, retryDisbursement: false });
  });

  it('retryDisbursement is true for loan operations on a BOOKED case whose latest payout attempt is unavailable, and retryBooking is false', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);

    expect(await flags('marco', maria.id)).toEqual({ retryBooking: false, retryDisbursement: true });
    expect(await flags('nina', maria.id)).toEqual({ retryBooking: false, retryDisbursement: true });
  });

  it('retryDisbursement is false for the loan operations supervisor on a BOOKED case whose latest payout attempt is unavailable', async () => {
    const maria = await mariaPending();
    await bookedAfterPayoutOutage(maria);

    expect((await flags('ella', maria.id)).retryDisbursement).toBe(false);
  });

  it('retryDisbursement is true on a BOOKED case with no payout attempt', async () => {
    const maria = await mariaPending();
    await bookedPayoutNotStarted(maria);

    expect(await flags('marco', maria.id)).toEqual({ retryBooking: false, retryDisbursement: true });
  });

  it('retryDisbursement stays true after a payout retry that fails as unavailable again', async () => {
    const maria = await mariaPending();
    const version = await bookedAfterPayoutOutage(maria);
    faults.setMode('disbursement', 'outage');
    const retried = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(version));
    expect(resultOf(retried).status).toBe('BOOKED');

    expect((await flags('marco', maria.id)).retryDisbursement).toBe(true);
  });

  it('retryDisbursement is false when the latest payout attempt was rejected', async () => {
    const maria = await mariaPending();
    const service = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
    jest.spyOn(service, 'disburse').mockRejectedValue(new ServiceRejectedError('disbursement', 'ALREADY_DISBURSED'));
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(resultOf(checked).status).toBe('BOOKED');

    expect(await flags('marco', maria.id)).toEqual({ retryBooking: false, retryDisbursement: false });
  });

  it('retryDisbursement is false when the latest payout attempt was a mismatch', async () => {
    const maria = await mariaPending();
    payoutReturns((payout) => ({ ...payout, amount: '147000.01' }));
    const checked = await postCheck(testApp, tokens.ella, maria.id, checkBody(maria.version));
    expect(payoutAttemptsOf(await readCase(testApp, tokens.marco, maria.id))[0]).toMatchObject({ outcome: 'mismatch' });
    expect(resultOf(checked).status).toBe('BOOKED');

    expect(await flags('marco', maria.id)).toEqual({ retryBooking: false, retryDisbursement: false });
  });

  it('retryDisbursement is false on a BOOKING_FAILED case', async () => {
    const maria = await mariaPending();
    await failedByCoreOutage(maria);

    expect((await flags('marco', maria.id)).retryDisbursement).toBe(false);
  });

  it('retryDisbursement goes false once the payout retry disburses the case', async () => {
    const maria = await mariaPending();
    const version = await bookedAfterPayoutOutage(maria);
    expect((await flags('marco', maria.id)).retryDisbursement).toBe(true);

    const retried = await postPayoutRetry(testApp, tokens.marco, maria.id, checkBody(version));

    expect(resultOf(retried).status).toBe('DISBURSED');
    expect((await flags('marco', maria.id)).retryDisbursement).toBe(false);
  });
});

// ===========================================================================
// The booking view: viewerIsMaker and the net proceeds before booking
// ===========================================================================

describe('the booking view on GET /applications/:id', () => {
  const readBooking = async (token: string, id: string): Promise<NonNullable<ApplicationDetail['booking']>> => {
    const response = await testApp.http().get(apiPath(`/applications/${id}`)).set(bearer(token));
    expect(response.status).toBe(200);
    const booking = (response.body as ApplicationDetail).booking;
    expect(booking).not.toBeNull();
    return booking!;
  };

  it('viewerIsMaker is true for Marco, who submitted the booking, and false for the supervisor Ella', async () => {
    const maria = await mariaPending();

    expect((await readBooking(tokens.marco, maria.id)).viewerIsMaker).toBe(true);
    expect((await readBooking(tokens.ella, maria.id)).viewerIsMaker).toBe(false);
  });

  it('viewerIsMaker is false for another loan operations user, decided by user id and not by role', async () => {
    const maria = await mariaPending();

    expect((await readBooking(tokens.nina, maria.id)).viewerIsMaker).toBe(false);
  });

  it('viewerIsMaker stays true for the maker after the check disburses the case', async () => {
    const maria = await mariaPending();
    await disbursedBy(maria);

    expect((await readBooking(tokens.marco, maria.id)).viewerIsMaker).toBe(true);
    expect((await readBooking(tokens.ella, maria.id)).viewerIsMaker).toBe(false);
  });

  it('F1: a case waiting for its check shows net proceeds 147000.00 and fee 3000.00', async () => {
    const maria = await mariaPending();

    const booking = await readBooking(tokens.ella, maria.id);

    expect({ netProceeds: booking.netProceeds, processingFee: booking.processingFee }).toEqual({ netProceeds: '147000.00', processingFee: '3000.00' });
  });

  it('F2: a case waiting for its check shows net proceeds 117600.00 and fee 2400.00', async () => {
    const joel = await joelPending();

    const booking = await readBooking(tokens.ella, joel.id);

    expect({ netProceeds: booking.netProceeds, processingFee: booking.processingFee }).toEqual({ netProceeds: '117600.00', processingFee: '2400.00' });
  });

  it('the figures shown before the check are the ones the payout then makes', async () => {
    const joel = await joelPending();
    const before = await readBooking(tokens.ella, joel.id);
    await disbursedBy(joel);

    const read = await readCase(testApp, tokens.ella, joel.id);

    expect(read.disbursement).toMatchObject({ netAmount: before.netProceeds, processingFeeDeducted: before.processingFee });
  });

  it('a submit answers with the maker flag and the figures', async () => {
    const accepted = await mariaOfferAccepted(testApp, tokens);

    const response = await postBooking(testApp, tokens.marco, accepted.id, bookingBody(accepted.version, DESTINATION_F1));

    expect(resultOf(response).outcome).toMatchObject({ viewerIsMaker: true, netProceeds: '147000.00', processingFee: '3000.00' });
  });

  it('an accepted offer that is not yet booked shows its net proceeds on the offer, for the submit panel', async () => {
    const maria = await mariaOfferAccepted(testApp, tokens);

    const read = await readCase(testApp, tokens.marco, maria.id);

    expect(read.booking).toBeNull();
    expect(read.offer).toMatchObject({ amount: '150000.00', processingFee: '3000.00', netProceeds: '147000.00' });
  });

  it('an accepted counter-offer shows its own net proceeds on the offer (F2)', async () => {
    const joel = await joelOfferAccepted(testApp, tokens);

    const read = await readCase(testApp, tokens.marco, joel.id);

    expect(read.offer).toMatchObject({ amount: '120000.00', processingFee: '2400.00', netProceeds: '117600.00' });
  });
});
