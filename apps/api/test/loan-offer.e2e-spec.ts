import { randomUUID } from 'node:crypto';
import { Offer, offerDocumentFingerprint, SEED_IDS } from '@whitebank-lending-mvp/base';
import {
  type ApplicationDetail,
  type CaseResponse,
  IDEMPOTENT_REPLAYED_HEADER,
  type OfferView,
  REVIEW_MESSAGES,
} from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { v1 } from './support/api-paths';
import { type Applicant, clearApplications, PERSONAS, readCase, submit } from './support/decision-support';
import { expectProblem, invalidFields, type ProblemBody } from './support/problem';
import { bearer, setUserRole } from './support/tokens';
import { createTestApp, ownerConnection, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/**
 * Task 9.5: the loan-offer Scenarios, the "Labels on an accepted case" and "E-signature in outage, bureau
 * unaffected" Scenarios of simulated-e-signature, and the role-access rows for the offer and the acceptance
 * (those rows are in access.e2e-spec.ts), through the HTTP API and the simulated core and e-signature only.
 */
const { maria, joel, ramon } = PERSONAS;
const SERVICE_TIMEOUT_MS = 2000;
const REPLAYED = IDEMPOTENT_REPLAYED_HEADER.toLowerCase();

/** Maria Santos asking for 300000.00 on a verified income of 72000.00: auto-approved for 280000.00 only. */
const MARIA_LOWER: Applicant = { ...maria, amount: '300000.00', declaredMonthlyIncome: '72000.00', verifiedMonthlyIncome: '72000.00' };

let testApp: TestApp;
let faults: SimulatedServiceFaults;
const tokens = {} as Record<'paolo' | 'rina' | 'ben' | 'marco' | 'ella' | 'leo', string>;

beforeAll(async () => {
  testApp = await createTestApp({ env: { SIM_SERVICE_TIMEOUT_MS: String(SERVICE_TIMEOUT_MS) } });
  await resetAndSeed(testApp.app);
  faults = testApp.app.get(SimulatedServiceFaults);
  for (const [key, user] of Object.entries(STAFF)) {
    testApp.clock.advanceSeconds(61);
    tokens[key as keyof typeof tokens] = (await signIn(testApp, user.email, user.console)).accessToken;
  }
}, 120_000);

beforeEach(async () => {
  resetFaults();
  await clearApplications(testApp);
});

afterAll(async () => {
  resetFaults();
  await testApp.app.close();
});

function resetFaults(): void {
  faults.setMode('core_banking', 'normal');
  faults.setMode('e_signature', 'normal');
}

// ---------------------------------------------------------------------------
// Calls and bodies
// ---------------------------------------------------------------------------

function prepare(id: string, token: string = tokens.paolo): Promise<Response> {
  return Promise.resolve(testApp.http().post(v1(`/applications/${id}/offer`)).set(bearer(token)));
}

function accept(id: string, body: Record<string, unknown>, options: { token?: string; key?: string | null } = {}): Promise<Response> {
  const token = options.token ?? tokens.paolo;
  const key = options.key === undefined ? randomUUID() : options.key;
  const call = testApp.http().post(v1(`/applications/${id}/offer-acceptance`)).set(bearer(token));
  return Promise.resolve(key === null ? call.send(body) : call.set('Idempotency-Key', key).send(body));
}

const acceptance = (version: number, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  version,
  borrowerAccepted: true,
  ...overrides,
});

const recommendCounterOffer = (version: number): Record<string, unknown> => ({
  version,
  decision: 'counter_offer',
  amount: '120000.00',
  tenorMonths: 36,
  reasonCode: 'RVW_AFFORDABILITY',
  note: 'Lower instalment fits his take-home pay.',
});

/**
 * The offer in a prepare answer. The spec says the answer is "the offer"; the design leaves its wrapper open, so this
 * takes the offer from a bare offer, from `{ offer }` or from `{ case }`, and fails clearly when none is there.
 */
function offerOf(response: Response): OfferView {
  const body = response.body as Record<string, unknown>;
  const wrapped = body.offer ?? (body.case as { offer?: unknown } | undefined)?.offer;
  const offer = (wrapped ?? body) as Partial<OfferView>;
  if (typeof offer.totalOfPayments !== 'string') {
    throw new Error(`The prepare answer (${response.status}) holds no offer: ${JSON.stringify(response.body).slice(0, 300)}`);
  }
  return offer as OfferView;
}

const decidedCase = (response: Response): ApplicationDetail => (response.body as CaseResponse).case;

// ---------------------------------------------------------------------------
// Case builders
// ---------------------------------------------------------------------------

async function autoApproved(applicant: Applicant): Promise<ApplicationDetail> {
  const created = await submit(testApp, tokens.paolo, applicant);
  expect(created.status).toBe('AUTO_APPROVED');
  return created;
}

/** Maria Santos, F1: AUTO_APPROVED for 150000.00 over 24 months, grade A, exactly what she asked for. */
const mariaAutoApproved = (): Promise<ApplicationDetail> => autoApproved(maria);

/** Joel Reyes, F2: REFERRED, recommended by Paolo Tan at 120000.00 over 36 months, then APPROVED by Rina Aquino. */
async function joelApproved(): Promise<ApplicationDetail> {
  const referred = await submit(testApp, tokens.paolo, joel);
  expect(referred.status).toBe('REFERRED');
  const recommended = await testApp
    .http()
    .post(v1(`/applications/${referred.id}/recommendation`))
    .set(bearer(tokens.paolo))
    .set('Idempotency-Key', randomUUID())
    .send(recommendCounterOffer(referred.version));
  if (recommended.status !== 200) {
    throw new Error(`Set-up recommendation failed with ${recommended.status}: ${JSON.stringify(recommended.body)}`);
  }
  const recommendedCase = decidedCase(recommended);
  const approved = await testApp
    .http()
    .post(v1(`/applications/${referred.id}/approval-decision`))
    .set(bearer(tokens.rina))
    .set('Idempotency-Key', randomUUID())
    .send({ version: recommendedCase.version, decision: 'approve' });
  if (approved.status !== 200) {
    throw new Error(`Set-up approval failed with ${approved.status}: ${JSON.stringify(approved.body)}`);
  }
  const detail = decidedCase(approved);
  expect(detail.status).toBe('APPROVED');
  return detail;
}

/** Prepares an offer and expects it to work, so a set-up failure reads clearly. */
async function withOffer(detail: ApplicationDetail): Promise<ApplicationDetail> {
  const response = await prepare(detail.id);
  if (response.status !== 201) {
    throw new Error(`Set-up offer failed with ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return readCase(testApp, tokens.paolo, detail.id);
}

/** A case with its offer, recorded as accepted by Paolo Tan. Returns the case as it is afterwards. */
async function accepted(detail: ApplicationDetail): Promise<ApplicationDetail> {
  const prepared = await withOffer(detail);
  const response = await accept(prepared.id, acceptance(prepared.version));
  if (response.status !== 200) {
    throw new Error(`Set-up acceptance failed with ${response.status}: ${JSON.stringify(response.body)}`);
  }
  const final = decidedCase(response);
  expect(final.status).toBe('OFFER_ACCEPTED');
  return final;
}

// ---------------------------------------------------------------------------
// What is stored, read as the owner, so a refused call can be shown to have changed nothing
// ---------------------------------------------------------------------------

interface Stored {
  readonly status: string;
  readonly version: number;
  readonly history: number;
  readonly offers: number;
  readonly acceptances: number;
}

async function stored(id: string): Promise<Stored> {
  const connection = await ownerConnection(testApp.app);
  const [app]: { status: string; version: number }[] = await connection.query('SELECT status, version FROM applications WHERE id = $1', [id]);
  const count = async (table: 'case_events' | 'offers' | 'offer_acceptances'): Promise<number> => {
    const [row]: { n: number }[] = await connection.query(`SELECT count(*)::int AS n FROM ${table} WHERE application_id = $1`, [id]);
    return row?.n ?? -1;
  };
  return {
    status: app?.status ?? 'MISSING',
    version: Number(app?.version),
    history: await count('case_events'),
    offers: await count('offers'),
    acceptances: await count('offer_acceptances'),
  };
}

async function expectUnchanged(id: string, before: Stored): Promise<void> {
  expect(await stored(id)).toEqual(before);
}

function expectFieldError(problem: ProblemBody, field: string, message?: string): void {
  expect(invalidFields(problem)).toContain(field);
  if (message !== undefined) {
    expect(problem.errors).toContainEqual({ field, message });
  }
}

// ---------------------------------------------------------------------------
// Money to the centavo
// ---------------------------------------------------------------------------

function centavos(amount: string): bigint {
  const [whole = '0', fraction = ''] = amount.split('.');
  return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, '0'));
}

const sum = (values: readonly string[]): bigint => values.reduce((total, value) => total + centavos(value), BigInt(0));

/** The Manila calendar date of the test app's clock, which is the date the core values a quote at. */
function manilaToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(testApp.clock.now());
}

/** Turns on a fault mode that the owner login cannot otherwise reach, for one test. */
function setFault(service: 'core_banking' | 'e_signature', mode: 'outage' | 'timeout'): void {
  faults.setMode(service, mode);
}

/** Makes an AUTO_APPROVED decision record recommend no amount. No seeded input reaches it, so the owner login builds it. */
async function removeRecommendedAmount(id: string): Promise<void> {
  const owner = await ownerConnection(testApp.app);
  await owner.query('ALTER TABLE decision_records DISABLE TRIGGER decision_records_immutable');
  try {
    await owner.query(`UPDATE decision_records SET evaluation = jsonb_set(evaluation, '{recommendedTerms,amount}', 'null'::jsonb) WHERE application_id = $1`, [id]);
  } finally {
    await owner.query('ALTER TABLE decision_records ENABLE TRIGGER decision_records_immutable');
  }
}

/** Makes Rina Aquino a second loan officer for one test and signs her in again; `restore` puts her role back. */
async function rinaAsSecondOfficer(): Promise<{ token: string; restore: () => Promise<void> }> {
  await setUserRole(testApp, SEED_IDS.staff.rinaAquino, 'loan_officer');
  testApp.clock.advanceSeconds(61);
  const token = (await signIn(testApp, STAFF.rina.email, STAFF.rina.console)).accessToken;
  return { token, restore: () => setUserRole(testApp, SEED_IDS.staff.rinaAquino, 'approver') };
}

// ===========================================================================
// The loan officer prepares the offer from the core's quote
// ===========================================================================

describe("loan-offer: the loan officer prepares the offer from the core's quote", () => {
  it("F1, Maria Santos's offer: 201 with 150000.00 over 24 months at 1.2000 percent a month, interest 43200.00, total 193200.00, fee 3000.00, 24 instalments of 8050.00", async () => {
    const mariaCase = await mariaAutoApproved();

    const response = await prepare(mariaCase.id);

    expect(response.status).toBe(201);
    expect(offerOf(response)).toMatchObject({
      amount: '150000.00',
      tenorMonths: 24,
      grade: 'A',
      monthlyAddOnRatePercent: '1.2000',
      interest: '43200.00',
      totalOfPayments: '193200.00',
      processingFee: '3000.00',
      instalmentCount: 24,
      regularInstalment: '8050.00',
      finalInstalment: '8050.00',
    });
  });

  it("F2, Joel Reyes's offer: 201 with 120000.00 over 36 months at 1.6000 percent, interest 69120.00, total 189120.00, fee 2400.00, 35 instalments of 5253.33 and a last of 5253.45", async () => {
    const joelCase = await joelApproved();

    const response = await prepare(joelCase.id);

    expect(response.status).toBe(201);
    expect(offerOf(response)).toMatchObject({
      amount: '120000.00',
      tenorMonths: 36,
      grade: 'C',
      monthlyAddOnRatePercent: '1.6000',
      interest: '69120.00',
      totalOfPayments: '189120.00',
      processingFee: '2400.00',
      instalmentCount: 36,
      regularInstalment: '5253.33',
      finalInstalment: '5253.45',
    });
  });

  it.each([
    ['F1, Maria Santos', mariaAutoApproved, 24],
    ['F2, Joel Reyes', joelApproved, 36],
    ['auto-approved for less than requested', () => autoApproved(MARIA_LOWER), 24],
  ] as const)('%s: the stored schedule reconciles to the centavo: instalments add up to the total of payments, principal to the amount, interest to the interest', async (_label, build, tenor) => {
    const offer = offerOf(await prepare((await build()).id));

    expect(offer.schedule).toHaveLength(tenor);
    expect(offer.schedule.map((line) => line.instalmentNumber)).toEqual(Array.from({ length: tenor }, (_, index) => index + 1));
    expect(sum(offer.schedule.map((line) => line.instalment))).toBe(centavos(offer.totalOfPayments));
    expect(sum(offer.schedule.map((line) => line.principalPart))).toBe(centavos(offer.amount));
    expect(sum(offer.schedule.map((line) => line.interestPart))).toBe(centavos(offer.interest));
    expect(centavos(offer.amount) + centavos(offer.interest)).toBe(centavos(offer.totalOfPayments));
    for (const line of offer.schedule) {
      expect(centavos(line.principalPart) + centavos(line.interestPart)).toBe(centavos(line.instalment));
    }
  });

  it('the headline instalments are read from the schedule: the regular one is line 1 and the final one is the last line', async () => {
    const offer = offerOf(await prepare((await joelApproved()).id));

    expect(offer.schedule[0]?.instalment).toBe(offer.regularInstalment);
    expect(offer.schedule.at(-1)?.instalment).toBe(offer.finalInstalment);
    expect(offer.schedule.slice(0, -1).every((line) => line.instalment === offer.regularInstalment)).toBe(true);
  });

  it('The figures are the core\'s: the offer is marked as quoted by "Simulated core banking", simulated, with a SIM-QT- reference and the date it was quoted for', async () => {
    const mariaCase = await mariaAutoApproved();

    const prepared = offerOf(await prepare(mariaCase.id));
    const read = (await readCase(testApp, tokens.paolo, mariaCase.id)).offer;

    for (const offer of [prepared, read]) {
      expect(offer).toMatchObject({ quoteProvider: 'Simulated core banking', simulated: true });
      expect(offer?.quoteReference.startsWith('SIM-QT-')).toBe(true);
      expect(offer?.valueDate).toBe(manilaToday());
    }
  });

  it('what is read from the case equals what was prepared, to the centavo', async () => {
    const joelCase = await joelApproved();

    const prepared = offerOf(await prepare(joelCase.id));
    const read = (await readCase(testApp, tokens.paolo, joelCase.id)).offer;

    expect(read).toEqual(prepared);
  });

  it('the offer is stored as the core returned it: the owner reads the same total, fee and quote reference', async () => {
    const mariaCase = await mariaAutoApproved();

    const offer = offerOf(await prepare(mariaCase.id));

    const rows = await (await ownerConnection(testApp.app)).query(
      'SELECT amount::text AS amount, tenor_months, total_of_payments::text AS total, processing_fee::text AS fee, quote_reference, simulated FROM offers WHERE application_id = $1',
      [mariaCase.id],
    );
    expect(rows).toEqual([{ amount: '150000.00', tenor_months: 24, total: '193200.00', fee: '3000.00', quote_reference: offer.quoteReference, simulated: true }]);
  });

  it("the offer names who prepared it: Paolo Tan, Loan officer", async () => {
    const mariaCase = await mariaAutoApproved();

    const offer = offerOf(await prepare(mariaCase.id));

    expect(offer.preparedBy).toEqual({ displayName: STAFF.paolo.name, roleLabel: 'Loan officer' });
  });

  it('a case with no offer reads offer null, and a prepared one reads it', async () => {
    const mariaCase = await mariaAutoApproved();

    expect((await readCase(testApp, tokens.paolo, mariaCase.id)).offer ?? null).toBeNull();
    await prepare(mariaCase.id);
    expect((await readCase(testApp, tokens.paolo, mariaCase.id)).offer).not.toBeNull();
  });

  it('a case id that is not a UUID is 422', async () => {
    expectProblem(await prepare('not-a-uuid'), 422, 'VALIDATION_FAILED');
  });

  it('a case id that does not exist is 404', async () => {
    expectProblem(await prepare(randomUUID()), 404, 'NOT_FOUND');
  });

  it('a request with no session is 401 and no offer is stored', async () => {
    const mariaCase = await mariaAutoApproved();
    const before = await stored(mariaCase.id);

    const response = await testApp.http().post(v1(`/applications/${mariaCase.id}/offer`));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    await expectUnchanged(mariaCase.id, before);
  });

  it.each(['put', 'patch', 'delete'] as const)('the offer endpoint has no %s verb: an offer can never be edited through the API', async (method) => {
    const mariaCase = await mariaAutoApproved();
    await prepare(mariaCase.id);

    const response = await testApp.http()[method](v1(`/applications/${mariaCase.id}/offer`)).set(bearer(tokens.paolo));

    expect([401, 403, 404, 405]).toContain(response.status);
    expect((await stored(mariaCase.id)).offers).toBe(1);
  });
});

// ===========================================================================
// The offer carries the terms the case was approved on
// ===========================================================================

describe('loan-offer: the offer carries the terms the case was approved on', () => {
  it('Auto-approved for less than requested: 280000.00 over 24 months, interest 80640.00, total 360640.00, fee 5600.00, 23 instalments of 15026.67 and a last of 15026.59', async () => {
    const lower = await autoApproved(MARIA_LOWER);
    expect(lower.amount).toBe('300000.00');
    expect(lower.decision.recommendedTerms).toMatchObject({ amount: '280000.00', tenorMonths: 24 });

    const response = await prepare(lower.id);

    expect(response.status).toBe(201);
    expect(offerOf(response)).toMatchObject({
      amount: '280000.00',
      tenorMonths: 24,
      grade: 'A',
      interest: '80640.00',
      totalOfPayments: '360640.00',
      processingFee: '5600.00',
      instalmentCount: 24,
      regularInstalment: '15026.67',
      finalInstalment: '15026.59',
    });
  });

  it('Auto-approved for less than requested: the offer says so, in the exact wording, with the request it differs from', async () => {
    const lower = await autoApproved(MARIA_LOWER);

    const offer = offerOf(await prepare(lower.id));

    expect(offer.differenceFromRequest).toMatchObject({ requestedAmount: '300000.00', requestedTenorMonths: 24, amountDiffers: true, tenorDiffers: false });
    expect(offer.differenceFromRequest?.text).toBe('Offer ₱280,000.00 is lower than the ₱300,000.00 requested: the recommended amount supported by verified income.');
    expect(offer.differenceFromRequest?.text).toBe(REVIEW_MESSAGES.offerLowerThanRequested('280000.00', '300000.00'));
  });

  it('the difference is also on the case as read afterwards, so the page can show it next to the offer', async () => {
    const lower = await autoApproved(MARIA_LOWER);
    await prepare(lower.id);

    const read = await readCase(testApp, tokens.paolo, lower.id);

    expect(read.offer?.differenceFromRequest?.text).toContain('is lower than the ₱300,000.00 requested');
  });

  it('Approved counter-offer differs from the request: 120000.00 over 36 months against 200000.00 over 24 months says so, in the exact wording', async () => {
    const joelCase = await joelApproved();
    expect(joelCase.amount).toBe('200000.00');
    expect(joelCase.tenorMonths).toBe(24);
    await prepare(joelCase.id);

    const read = await readCase(testApp, tokens.paolo, joelCase.id);

    expect(read.offer?.differenceFromRequest).toMatchObject({ requestedAmount: '200000.00', requestedTenorMonths: 24, amountDiffers: true, tenorDiffers: true });
    expect(read.offer?.differenceFromRequest?.text).toBe('Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer.');
  });

  it('the offer on an approved case is made from the approved terms and the offer on an auto-approved case from the recommended terms', async () => {
    const joelOffer = offerOf(await prepare((await joelApproved()).id));
    const mariaOffer = offerOf(await prepare((await mariaAutoApproved()).id));

    expect(joelOffer.basis).toBe('approved_terms');
    expect(mariaOffer.basis).toBe('recommended_terms');
  });

  it('Offer equal to the request: Maria Santos F1 gets no difference message, on the answer or on the case', async () => {
    const mariaCase = await mariaAutoApproved();

    const prepared = offerOf(await prepare(mariaCase.id));
    const read = (await readCase(testApp, tokens.paolo, mariaCase.id)).offer;

    expect(prepared.differenceFromRequest).toBeNull();
    expect(read?.differenceFromRequest).toBeNull();
  });

  it('Auto-approved case with no recommended amount: 409 OFFER_NOT_AVAILABLE and no offer is stored', async () => {
    const mariaCase = await mariaAutoApproved();
    await removeRecommendedAmount(mariaCase.id);
    const read = await readCase(testApp, tokens.paolo, mariaCase.id);
    expect(read.decision.recommendedTerms?.amount ?? null).toBeNull();
    const before = await stored(mariaCase.id);

    const response = await prepare(mariaCase.id);

    expectProblem(response, 409, 'OFFER_NOT_AVAILABLE');
    await expectUnchanged(mariaCase.id, before);
    expect(before.offers).toBe(0);
  });

  it('a case with no amount to offer does not ask the core: the answer is 409 even while core banking is in outage', async () => {
    const mariaCase = await mariaAutoApproved();
    await removeRecommendedAmount(mariaCase.id);
    setFault('core_banking', 'outage');

    const response = await prepare(mariaCase.id);

    expectProblem(response, 409, 'OFFER_NOT_AVAILABLE');
  });
});

// ===========================================================================
// A core banking outage prepares no offer
// ===========================================================================

describe('loan-offer: a core banking outage prepares no offer', () => {
  it('Core banking in outage: 503 DEPENDENCY_UNAVAILABLE with the exact detail, no offer, and status, version and history unchanged', async () => {
    const mariaCase = await mariaAutoApproved();
    const before = await stored(mariaCase.id);
    setFault('core_banking', 'outage');

    const response = await prepare(mariaCase.id);

    const problem = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(problem.detail).toBe('Core banking (simulated) is unavailable (outage). No offer was prepared. Try again shortly.');
    await expectUnchanged(mariaCase.id, before);
    expect(before.offers).toBe(0);
    expect((await readCase(testApp, tokens.paolo, mariaCase.id)).offer ?? null).toBeNull();
  });

  it('an outage answers at once, not after the service timeout', async () => {
    const mariaCase = await mariaAutoApproved();
    setFault('core_banking', 'outage');

    const started = Date.now();
    await prepare(mariaCase.id);

    expect(Date.now() - started).toBeLessThan(SERVICE_TIMEOUT_MS - 500);
  });

  it('Core banking in timeout with a 2 second service timeout: the answer arrives after about 2 seconds with 503 DEPENDENCY_UNAVAILABLE naming "timeout", and no offer is stored', async () => {
    const mariaCase = await mariaAutoApproved();
    const before = await stored(mariaCase.id);
    setFault('core_banking', 'timeout');

    const started = Date.now();
    const response = await prepare(mariaCase.id);
    const elapsedMs = Date.now() - started;

    const problem = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(problem.detail).toBe('Core banking (simulated) is unavailable (timeout). No offer was prepared. Try again shortly.');
    expect(elapsedMs).toBeGreaterThanOrEqual(SERVICE_TIMEOUT_MS - 100);
    expect(elapsedMs).toBeLessThan(SERVICE_TIMEOUT_MS * 3);
    await expectUnchanged(mariaCase.id, before);
  });

  it('a core that commits and then never answers is treated as a timeout by a quote: 503 and no offer', async () => {
    const mariaCase = await mariaAutoApproved();
    faults.setMode('core_banking', 'timeout_after_commit');

    const response = await prepare(mariaCase.id);

    const problem = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(problem.detail).toContain('(timeout)');
    expect((await stored(mariaCase.id)).offers).toBe(0);
  });

  it('Trying again after the outage: the same case then gets its offer with the core\'s figures', async () => {
    const mariaCase = await mariaAutoApproved();
    setFault('core_banking', 'outage');
    expectProblem(await prepare(mariaCase.id), 503, 'DEPENDENCY_UNAVAILABLE');
    faults.setMode('core_banking', 'normal');

    const response = await prepare(mariaCase.id);

    expect(response.status).toBe(201);
    expect(offerOf(response)).toMatchObject({ totalOfPayments: '193200.00', processingFee: '3000.00', instalmentCount: 24 });
    expect((await stored(mariaCase.id)).offers).toBe(1);
  });

  it('after a timeout, trying again once the core answers is 201, not 200: nothing was stored by the failed try', async () => {
    const joelCase = await joelApproved();
    setFault('core_banking', 'timeout');
    await prepare(joelCase.id);
    faults.setMode('core_banking', 'normal');

    const response = await prepare(joelCase.id);

    expect(response.status).toBe(201);
  });

  it('the core\'s outage does not touch e-signature: an e-signature call still works', async () => {
    const mariaCase = await withOffer(await mariaAutoApproved());
    setFault('core_banking', 'outage');

    const response = await accept(mariaCase.id, acceptance(mariaCase.version));

    expect(response.status).toBe(200);
  });
});

// ===========================================================================
// A case has at most one offer, and it never changes
// ===========================================================================

describe('loan-offer: a case has at most one offer, and it never changes', () => {
  it('Preparing twice: the second is 200 with the same offer and the case still has one offer', async () => {
    const mariaCase = await mariaAutoApproved();
    const first = await prepare(mariaCase.id);

    const second = await prepare(mariaCase.id);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(offerOf(second)).toEqual(offerOf(first));
    expect((await stored(mariaCase.id)).offers).toBe(1);
  });

  it('preparing again does not ask the core again: the stored offer is returned even while core banking is in outage', async () => {
    const mariaCase = await mariaAutoApproved();
    const first = await prepare(mariaCase.id);
    setFault('core_banking', 'outage');

    const second = await prepare(mariaCase.id);

    expect(second.status).toBe(200);
    expect(offerOf(second)).toEqual(offerOf(first));
  });

  it('preparing again changes nothing: version and history stay as they were', async () => {
    const mariaCase = await mariaAutoApproved();
    await prepare(mariaCase.id);
    const after = await stored(mariaCase.id);

    await prepare(mariaCase.id);
    await prepare(mariaCase.id);

    await expectUnchanged(mariaCase.id, after);
  });

  it('Two prepares at the same time: exactly one offer is stored and both responses show it', async () => {
    const mariaCase = await mariaAutoApproved();

    const [a, b] = await Promise.all([prepare(mariaCase.id), prepare(mariaCase.id)]);

    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(offerOf(a)).toEqual(offerOf(b));
    expect((await stored(mariaCase.id)).offers).toBe(1);
  });

  it('five prepares at the same time still store exactly one offer, and every answer is the same offer', async () => {
    const joelCase = await joelApproved();

    const responses = await Promise.all(Array.from({ length: 5 }, () => prepare(joelCase.id)));

    expect(responses.filter((response) => response.status === 201)).toHaveLength(1);
    expect(responses.every((response) => response.status === 200 || response.status === 201)).toBe(true);
    const ids = new Set(responses.map((response) => offerOf(response).id));
    expect(ids.size).toBe(1);
    expect((await stored(joelCase.id)).offers).toBe(1);
  });
});

// ===========================================================================
// Only a loan officer prepares an offer, for an approved case
// ===========================================================================

describe('loan-offer: only a loan officer prepares an offer, for an approved case', () => {
  it('Approver tries to prepare the offer: Rina Aquino on Joel Reyes\'s APPROVED case is 403 ROLE_NOT_ALLOWED and no offer is stored', async () => {
    const joelCase = await joelApproved();
    const before = await stored(joelCase.id);

    const response = await prepare(joelCase.id, tokens.rina);

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    await expectUnchanged(joelCase.id, before);
  });

  it.each([
    ['Ben Castro (approver)', 'ben'],
    ['Marco Bautista (loan operations)', 'marco'],
    ['Ella Reyes (loan operations supervisor)', 'ella'],
    ['Leo Santiago (tenant administrator)', 'leo'],
  ] as const)('%s is refused 403 ROLE_NOT_ALLOWED and nothing is stored', async (_label, who) => {
    const mariaCase = await mariaAutoApproved();
    const before = await stored(mariaCase.id);

    const response = await prepare(mariaCase.id, tokens[who]);

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    await expectUnchanged(mariaCase.id, before);
  });

  it('a refused role does not ask the core: Marco Bautista is told 403 even while core banking is in outage', async () => {
    const mariaCase = await mariaAutoApproved();
    setFault('core_banking', 'outage');

    const response = await prepare(mariaCase.id, tokens.marco);

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
  });

  it('Offer for a referred case: Joel Reyes REFERRED is 409 OFFER_NOT_AVAILABLE with the exact detail and no offer is stored', async () => {
    const referred = await submit(testApp, tokens.paolo, joel);
    expect(referred.status).toBe('REFERRED');
    const before = await stored(referred.id);

    const response = await prepare(referred.id);

    const problem = expectProblem(response, 409, 'OFFER_NOT_AVAILABLE');
    expect(problem.detail).toBe('An offer can be prepared only for an approved or auto-approved case.');
    await expectUnchanged(referred.id, before);
  });

  it('Offer for a declined case: Ramon Cruz AUTO_DECLINED is 409 OFFER_NOT_AVAILABLE and no offer is stored', async () => {
    const declined = await submit(testApp, tokens.paolo, ramon);
    expect(declined.status).toBe('AUTO_DECLINED');
    const before = await stored(declined.id);

    const response = await prepare(declined.id);

    expectProblem(response, 409, 'OFFER_NOT_AVAILABLE');
    await expectUnchanged(declined.id, before);
  });

  it('Offer for a recommended case: Joel Reyes RECOMMENDED but not yet approved is 409 OFFER_NOT_AVAILABLE', async () => {
    const referred = await submit(testApp, tokens.paolo, joel);
    const recommended = await testApp
      .http()
      .post(v1(`/applications/${referred.id}/recommendation`))
      .set(bearer(tokens.paolo))
      .set('Idempotency-Key', randomUUID())
      .send(recommendCounterOffer(referred.version));
    expect(recommended.status).toBe(200);
    const before = await stored(referred.id);

    const response = await prepare(referred.id);

    expectProblem(response, 409, 'OFFER_NOT_AVAILABLE');
    await expectUnchanged(referred.id, before);
  });

  it('a refused status does not ask the core: a referred case is 409 even while core banking is in outage', async () => {
    const referred = await submit(testApp, tokens.paolo, joel);
    setFault('core_banking', 'outage');

    const response = await prepare(referred.id);

    expectProblem(response, 409, 'OFFER_NOT_AVAILABLE');
  });
});

// ===========================================================================
// The loan officer records the borrower's acceptance with a simulated e-signature
// ===========================================================================

describe("loan-offer: the loan officer records the borrower's acceptance with a simulated e-signature", () => {
  it('F1, Maria Santos accepts: 200, the case is OFFER_ACCEPTED, and the acceptance shows who accepted, who recorded it, the SIM-ES- reference labelled simulated, and the time', async () => {
    const prepared = await withOffer(await mariaAutoApproved());

    const response = await accept(prepared.id, acceptance(prepared.version));

    expect(response.status).toBe(200);
    const detail = decidedCase(response);
    expect(detail.status).toBe('OFFER_ACCEPTED');
    expect(detail.version).toBeGreaterThan(prepared.version);
    expect(detail.acceptance).toMatchObject({
      offerId: prepared.offer?.id,
      acceptedByName: 'Maria Santos',
      recordedBy: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      signatureProvider: 'Simulated e-signature',
      simulated: true,
    });
    expect(detail.acceptance?.signatureReference).toMatch(/^SIM-ES-[0-9A-F]{12}$/);
    expect(Number.isNaN(Date.parse(detail.acceptance?.signedAt ?? ''))).toBe(false);
  });

  it('F1, Maria Santos accepts: the newest history entry is "Auto-approved to Offer accepted" by Paolo Tan, Loan officer, with a reason naming the simulated e-signature reference', async () => {
    const prepared = await withOffer(await mariaAutoApproved());

    const detail = decidedCase(await accept(prepared.id, acceptance(prepared.version)));

    const [newest] = (await readCase(testApp, tokens.paolo, prepared.id)).history;
    expect(newest).toMatchObject({
      fromStatus: 'AUTO_APPROVED',
      toStatus: 'OFFER_ACCEPTED',
      actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
    });
    expect(newest?.reason).toContain(detail.acceptance?.signatureReference);
    expect(newest?.reason?.toLowerCase()).toContain('simulated e-signature');
  });

  it('F1: exactly one history entry is added by the acceptance', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);

    await accept(prepared.id, acceptance(prepared.version));

    const after = await stored(prepared.id);
    expect(after.history).toBe(before.history + 1);
    expect(after.acceptances).toBe(1);
  });

  it('the stored acceptance names the signed-in officer, the offer and the signature, with the borrower\'s confirmation', async () => {
    const prepared = await withOffer(await mariaAutoApproved());

    const detail = decidedCase(await accept(prepared.id, acceptance(prepared.version)));

    const owner = await ownerConnection(testApp.app);
    const rows = await owner.query(
      'SELECT offer_id, document_reference, document_fingerprint, recorded_by, borrower_accepted, signature_reference, signature_provider, simulated FROM offer_acceptances WHERE application_id = $1',
      [prepared.id],
    );
    // What the e-signature service signed is on record: the accepted offer's id and the fingerprint of its figures.
    const acceptedOffer = await owner.getRepository(Offer).findOneByOrFail({ applicationId: prepared.id });
    expect(rows).toEqual([
      {
        offer_id: prepared.offer?.id,
        document_reference: acceptedOffer.id,
        document_fingerprint: offerDocumentFingerprint(acceptedOffer),
        recorded_by: SEED_IDS.staff.paoloTan,
        borrower_accepted: true,
        signature_reference: detail.acceptance?.signatureReference,
        signature_provider: 'Simulated e-signature',
        simulated: true,
      },
    ]);
  });

  it('F2, Joel Reyes accepts the counter-offer: the case is OFFER_ACCEPTED and the acceptance refers to the offer of 120000.00 over 36 months', async () => {
    const prepared = await withOffer(await joelApproved());
    expect(prepared.offer).toMatchObject({ amount: '120000.00', tenorMonths: 36 });

    const response = await accept(prepared.id, acceptance(prepared.version));

    expect(response.status).toBe(200);
    const detail = decidedCase(response);
    expect(detail.status).toBe('OFFER_ACCEPTED');
    expect(detail.acceptance?.offerId).toBe(prepared.offer?.id);
    expect(detail.acceptance?.acceptedByName).toBe('Joel Reyes');
    expect(detail.history[0]).toMatchObject({ fromStatus: 'APPROVED', toStatus: 'OFFER_ACCEPTED' });
  });

  it('acceptance leaves the offer untouched: the figures are the same after as before', async () => {
    const prepared = await withOffer(await joelApproved());

    const detail = decidedCase(await accept(prepared.id, acceptance(prepared.version)));

    expect(detail.offer).toEqual(prepared.offer);
  });

  it('Loan operations can see the accepted case: Marco Bautista opens it with its offer and acceptance', async () => {
    const final = await accepted(await mariaAutoApproved());

    const seen = await readCase(testApp, tokens.marco, final.id);

    expect(seen.status).toBe('OFFER_ACCEPTED');
    expect(seen.offer).toEqual(final.offer);
    expect(seen.acceptance).toEqual(final.acceptance);
    expect(seen.acceptance?.signatureReference).toMatch(/^SIM-ES-[0-9A-F]{12}$/);
  });

  it('Labels on an accepted case: read from the API, the signature reference carries the simulated label and the name "Simulated e-signature", and the history names the simulated e-signature', async () => {
    const final = await accepted(await mariaAutoApproved());

    const read = await readCase(testApp, tokens.paolo, final.id);

    expect(read.acceptance).toMatchObject({ simulated: true, signatureProvider: 'Simulated e-signature' });
    expect(read.history[0]?.reason?.toLowerCase()).toContain('simulated e-signature');
  });

  it('Default mode: with no e-signature fault mode configured, the e-signature service answers normally', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    expect(faults.getMode('e_signature')).toBe('normal');

    const response = await accept(prepared.id, acceptance(prepared.version));

    expect(response.status).toBe(200);
  });

  it('two cases accepted with different keys get different signature references', async () => {
    const mariaFinal = await accepted(await mariaAutoApproved());
    const joelFinal = await accepted(await joelApproved());

    expect(mariaFinal.acceptance?.signatureReference).not.toBe(joelFinal.acceptance?.signatureReference);
  });
});

// ===========================================================================
// Acceptance needs a prepared offer and the borrower's confirmation
// ===========================================================================

describe("loan-offer: acceptance needs a prepared offer and the borrower's confirmation", () => {
  it('Acceptance before the offer is prepared: 409 OFFER_NOT_AVAILABLE with the exact detail, and nothing is stored', async () => {
    const mariaCase = await mariaAutoApproved();
    const before = await stored(mariaCase.id);

    const response = await accept(mariaCase.id, acceptance(mariaCase.version));

    const problem = expectProblem(response, 409, 'OFFER_NOT_AVAILABLE');
    expect(problem.detail).toBe("Prepare the offer before recording the borrower's acceptance.");
    await expectUnchanged(mariaCase.id, before);
  });

  it('an acceptance with no offer does not call the e-signature service: it is 409 even while e-signature is in outage', async () => {
    const mariaCase = await mariaAutoApproved();
    setFault('e_signature', 'outage');

    const response = await accept(mariaCase.id, acceptance(mariaCase.version));

    expectProblem(response, 409, 'OFFER_NOT_AVAILABLE');
  });

  it.each([
    ['false', false],
    ['null', null],
    ['the text "true"', 'true'],
    ['the number 1', 1],
    ['an empty object', {}],
  ])('Borrower\'s acceptance not stated: borrowerAccepted as %s is 422 with a field error for borrowerAccepted and nothing is stored', async (_label, value) => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);

    const response = await accept(prepared.id, acceptance(prepared.version, { borrowerAccepted: value }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'borrowerAccepted', 'Confirm that the borrower accepted the offer.');
    await expectUnchanged(prepared.id, before);
  });

  it('Borrower\'s acceptance not stated: a body without borrowerAccepted is 422 with the same field error', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);

    const response = await accept(prepared.id, { version: prepared.version });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'borrowerAccepted', REVIEW_MESSAGES.borrowerAcceptedRequired);
    await expectUnchanged(prepared.id, before);
  });

  it('an acceptance whose confirmation is missing does not call the e-signature service: it is 422 even while e-signature is in outage', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    setFault('e_signature', 'outage');

    const response = await accept(prepared.id, acceptance(prepared.version, { borrowerAccepted: false }));

    expectProblem(response, 422, 'VALIDATION_FAILED');
  });

  it.each([
    ['no version', {}, 'version'],
    ['a version of zero', { version: 0 }, 'version'],
    ['a fractional version', { version: 1.5 }, 'version'],
    ['a version sent as text', { version: '1' }, 'version'],
    ['an extra field "signatureReference"', { signatureReference: 'SIM-ES-000000000000' }, 'signatureReference'],
    ['an extra field "recordedBy"', { recordedBy: SEED_IDS.staff.rinaAquino }, 'recordedBy'],
    ['an extra field "offerId"', { offerId: randomUUID() }, 'offerId'],
  ] as const)('a body with %s is 422 with a field error for %s and nothing is stored', async (_label, change, field) => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);
    const body: Record<string, unknown> = { ...acceptance(prepared.version), ...change };
    if (field === 'version' && Object.keys(change).length === 0) {
      delete body.version;
    }

    const response = await accept(prepared.id, body);

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), field);
    await expectUnchanged(prepared.id, before);
  });

  it('a case id that is not a UUID is 422', async () => {
    expectProblem(await accept('not-a-uuid', acceptance(1)), 422, 'VALIDATION_FAILED');
  });

  it('a case id that does not exist is 404', async () => {
    expectProblem(await accept(randomUUID(), acceptance(1)), 404, 'NOT_FOUND');
  });

  it('a request with no session is 401 and nothing is stored', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);

    const response = await testApp
      .http()
      .post(v1(`/applications/${prepared.id}/offer-acceptance`))
      .set('Idempotency-Key', randomUUID())
      .send(acceptance(prepared.version));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    await expectUnchanged(prepared.id, before);
  });
});

// ===========================================================================
// An unavailable e-signature service records nothing
// ===========================================================================

describe('loan-offer: an unavailable e-signature service records nothing', () => {
  it('E-signature in outage: 503 DEPENDENCY_UNAVAILABLE with the exact detail, the case is still AUTO_APPROVED with no acceptance and no new history entry', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);
    setFault('e_signature', 'outage');

    const response = await accept(prepared.id, acceptance(prepared.version));

    const problem = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(problem.detail).toBe('E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly.');
    await expectUnchanged(prepared.id, before);
    expect(before).toMatchObject({ status: 'AUTO_APPROVED', acceptances: 0 });
    const read = await readCase(testApp, tokens.paolo, prepared.id);
    expect(read.status).toBe('AUTO_APPROVED');
    expect(read.acceptance ?? null).toBeNull();
  });

  it('an outage answers at once, not after the service timeout', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    setFault('e_signature', 'outage');

    const started = Date.now();
    await accept(prepared.id, acceptance(prepared.version));

    expect(Date.now() - started).toBeLessThan(SERVICE_TIMEOUT_MS - 500);
  });

  it('E-signature in timeout with a 2 second service timeout: the answer arrives after about 2 seconds with 503 DEPENDENCY_UNAVAILABLE naming "timeout", and nothing is recorded', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);
    setFault('e_signature', 'timeout');

    const started = Date.now();
    const response = await accept(prepared.id, acceptance(prepared.version));
    const elapsedMs = Date.now() - started;

    const problem = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(problem.detail).toBe('E-signature (simulated) is unavailable (timeout). Nothing was recorded. Try again shortly.');
    expect(elapsedMs).toBeGreaterThanOrEqual(SERVICE_TIMEOUT_MS - 100);
    expect(elapsedMs).toBeLessThan(SERVICE_TIMEOUT_MS * 3);
    await expectUnchanged(prepared.id, before);
  });

  it('a refused acceptance does not use up its idempotency key: the same key works once e-signature answers', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const key = randomUUID();
    setFault('e_signature', 'outage');
    expectProblem(await accept(prepared.id, acceptance(prepared.version), { key }), 503, 'DEPENDENCY_UNAVAILABLE');
    faults.setMode('e_signature', 'normal');

    const retry = await accept(prepared.id, acceptance(prepared.version), { key });

    expect(retry.status).toBe(200);
    expect(retry.headers[REPLAYED]).toBeUndefined();
    expect(decidedCase(retry).status).toBe('OFFER_ACCEPTED');
  });

  it('an acceptance already recorded is replayed with its original answer even while e-signature is in outage', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const key = randomUUID();
    const first = await accept(prepared.id, acceptance(prepared.version), { key });
    setFault('e_signature', 'outage');

    const replay = await accept(prepared.id, acceptance(prepared.version), { key });

    expect(replay.status).toBe(200);
    expect(replay.headers[REPLAYED]).toBe('true');
    expect(decidedCase(replay).acceptance?.signatureReference).toBe(decidedCase(first).acceptance?.signatureReference);
  });

  it('the e-signature outage does not touch core banking: an offer can still be prepared', async () => {
    const mariaCase = await mariaAutoApproved();
    setFault('e_signature', 'outage');

    const response = await prepare(mariaCase.id);

    expect(response.status).toBe(201);
  });
});

// ===========================================================================
// Only a loan officer records acceptance, from an approved case, on the current version
// ===========================================================================

describe('loan-offer: only a loan officer records acceptance, from an approved case, on the current version', () => {
  it('Loan operations tries to record acceptance: Marco Bautista on Maria Santos\'s OFFER_ACCEPTED case is 403 ROLE_NOT_ALLOWED', async () => {
    const final = await accepted(await mariaAutoApproved());
    const before = await stored(final.id);

    const response = await accept(final.id, acceptance(final.version), { token: tokens.marco });

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    await expectUnchanged(final.id, before);
  });

  it.each([
    ['Marco Bautista (loan operations)', 'marco'],
    ['Ella Reyes (loan operations supervisor)', 'ella'],
    ['Rina Aquino (approver)', 'rina'],
    ['Ben Castro (approver)', 'ben'],
    ['Leo Santiago (tenant administrator)', 'leo'],
  ] as const)('%s recording an acceptance on a case with an offer is 403 ROLE_NOT_ALLOWED and nothing is stored', async (_label, who) => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);

    const response = await accept(prepared.id, acceptance(prepared.version), { token: tokens[who] });

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    await expectUnchanged(prepared.id, before);
  });

  it('a refused role does not use up the idempotency key', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const key = randomUUID();

    const refused = await accept(prepared.id, acceptance(prepared.version), { token: tokens.marco, key });
    const acceptedAfterRefusal = await accept(prepared.id, acceptance(prepared.version), { key });

    expectProblem(refused, 403, 'ROLE_NOT_ALLOWED');
    expect(acceptedAfterRefusal.status).toBe(200);
    expect(acceptedAfterRefusal.headers[REPLAYED]).toBeUndefined();
  });

  it('Accepting twice with different keys: 409 INVALID_STATUS_TRANSITION and there is still one acceptance', async () => {
    const final = await accepted(await mariaAutoApproved());
    const before = await stored(final.id);

    const response = await accept(final.id, acceptance(final.version), { key: randomUUID() });

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    await expectUnchanged(final.id, before);
    expect(before.acceptances).toBe(1);
  });

  it('accepting twice with different keys, from the version the first acceptance started from, is CONCURRENT_UPDATE: the version is checked before the status', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    await accept(prepared.id, acceptance(prepared.version));
    const before = await stored(prepared.id);

    const response = await accept(prepared.id, acceptance(prepared.version), { key: randomUUID() });

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    await expectUnchanged(prepared.id, before);
  });

  it('a case that was never approved cannot take an acceptance: a REFERRED case is 409 INVALID_STATUS_TRANSITION and nothing is stored', async () => {
    const referred = await submit(testApp, tokens.paolo, joel);
    const before = await stored(referred.id);

    const response = await accept(referred.id, acceptance(referred.version));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    await expectUnchanged(referred.id, before);
  });

  it('Acceptance from a stale page: a version one behind the case is 409 CONCURRENT_UPDATE telling the officer to reload, and nothing is stored', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);

    const response = await accept(prepared.id, acceptance(prepared.version - 1));

    const problem = expectProblem(response, 409, 'CONCURRENT_UPDATE');
    expect(problem.detail.toLowerCase()).toContain('reload');
    await expectUnchanged(prepared.id, before);
  });

  it('an acceptance from a version ahead of the case is 409 CONCURRENT_UPDATE as well', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);

    const response = await accept(prepared.id, acceptance(prepared.version + 1));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    await expectUnchanged(prepared.id, before);
  });

  it('a stale acceptance does not call the e-signature service: it is 409 even while e-signature is in outage', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    setFault('e_signature', 'outage');

    const response = await accept(prepared.id, acceptance(prepared.version - 1));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
  });

  it('two acceptances at the same time from the same version with different keys store exactly one acceptance and one history entry, and the other is 409', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);

    const responses = await Promise.all([
      accept(prepared.id, acceptance(prepared.version)),
      accept(prepared.id, acceptance(prepared.version)),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const loser = responses.find((response) => response.status === 409) as Response;
    expect(['CONCURRENT_UPDATE', 'INVALID_STATUS_TRANSITION']).toContain((loser.body as ProblemBody).code);
    const after = await stored(prepared.id);
    expect(after.acceptances).toBe(1);
    expect(after.history).toBe(before.history + 1);
    expect(after.status).toBe('OFFER_ACCEPTED');
  });
});

// ===========================================================================
// Recording acceptance is idempotent
// ===========================================================================

describe('loan-offer: recording acceptance is idempotent', () => {
  it('Acceptance sent twice: the second is 200 with the same acceptance and signature reference and Idempotent-Replayed true, with one acceptance and one "Auto-approved to Offer accepted" history entry', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const key = randomUUID();
    const body = acceptance(prepared.version);

    const first = await accept(prepared.id, body, { key });
    const second = await accept(prepared.id, body, { key });

    expect(first.status).toBe(200);
    expect(first.headers[REPLAYED]).toBeUndefined();
    expect(second.status).toBe(200);
    expect(second.headers[REPLAYED]).toBe('true');
    expect(decidedCase(second).acceptance).toEqual(decidedCase(first).acceptance);
    expect(decidedCase(second).acceptance?.signatureReference).toBe(decidedCase(first).acceptance?.signatureReference);
    const read = await readCase(testApp, tokens.paolo, prepared.id);
    expect(read.history.filter((entry) => entry.fromStatus === 'AUTO_APPROVED' && entry.toStatus === 'OFFER_ACCEPTED')).toHaveLength(1);
    expect((await stored(prepared.id)).acceptances).toBe(1);
  });

  it('a replay does not bump the case version or add history', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const key = randomUUID();
    const body = acceptance(prepared.version);
    await accept(prepared.id, body, { key });
    const after = await stored(prepared.id);

    await accept(prepared.id, body, { key });
    await accept(prepared.id, body, { key });

    await expectUnchanged(prepared.id, after);
  });

  it('two simultaneous sends of the same acceptance store exactly one acceptance, both answer 200, one is a replay, and both carry the same signature reference', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const key = randomUUID();
    const body = acceptance(prepared.version);

    const [a, b] = await Promise.all([accept(prepared.id, body, { key }), accept(prepared.id, body, { key })]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a, b].filter((response) => response.headers[REPLAYED] === 'true')).toHaveLength(1);
    expect(decidedCase(a).acceptance?.signatureReference).toBe(decidedCase(b).acceptance?.signatureReference);
    const after = await stored(prepared.id);
    expect(after.acceptances).toBe(1);
    expect(after.history).toBe(prepared.history.length + 1);
  });

  it('Missing idempotency key on acceptance: 422 with a field error for Idempotency-Key and nothing is recorded', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const before = await stored(prepared.id);

    const response = await accept(prepared.id, acceptance(prepared.version), { key: null });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
    await expectUnchanged(prepared.id, before);
  });

  it.each(['not-a-uuid', '12345', '', 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz', 'a1000000-0000-4000-8000-00000000030'])(
    'an Idempotency-Key of "%s" is not a UUID: 422 with a field error for Idempotency-Key and nothing is recorded',
    async (key) => {
      const prepared = await withOffer(await mariaAutoApproved());
      const before = await stored(prepared.id);

      const response = await accept(prepared.id, acceptance(prepared.version), { key });

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
      await expectUnchanged(prepared.id, before);
    },
  );

  it('Same key used on another case: Joel Reyes\'s APPROVED case is 409 IDEMPOTENCY_KEY_REUSED and is unchanged', async () => {
    const mariaPrepared = await withOffer(await mariaAutoApproved());
    const joelPrepared = await withOffer(await joelApproved());
    const key = randomUUID();
    await accept(mariaPrepared.id, acceptance(mariaPrepared.version), { key });
    const before = await stored(joelPrepared.id);

    const response = await accept(joelPrepared.id, acceptance(joelPrepared.version), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    await expectUnchanged(joelPrepared.id, before);
    expect(before).toMatchObject({ status: 'APPROVED', acceptances: 0 });
  });

  it('the same key with a different body is 409 IDEMPOTENCY_KEY_REUSED and the original acceptance is untouched', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const key = randomUUID();
    const first = decidedCase(await accept(prepared.id, acceptance(prepared.version), { key }));
    const after = await stored(prepared.id);

    const response = await accept(prepared.id, acceptance(prepared.version + 1), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    await expectUnchanged(prepared.id, after);
    expect((await readCase(testApp, tokens.paolo, prepared.id)).acceptance).toEqual(first.acceptance);
  });

  it('the same key and body sent by another loan officer is 409 IDEMPOTENCY_KEY_REUSED and the original is untouched', async () => {
    const prepared = await withOffer(await mariaAutoApproved());
    const key = randomUUID();
    const body = acceptance(prepared.version);
    await accept(prepared.id, body, { key });
    const after = await stored(prepared.id);
    const second = await rinaAsSecondOfficer();
    try {
      const response = await accept(prepared.id, body, { key, token: second.token });

      expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
      await expectUnchanged(prepared.id, after);
    } finally {
      await second.restore();
    }
  });

  it('an acceptance key used for the first time on a case whose acceptance already exists with another key does not create a second signature', async () => {
    const final = await accepted(await mariaAutoApproved());

    const response = await accept(final.id, acceptance(final.version), { key: randomUUID() });

    expect(response.status).toBe(409);
    expect((await stored(final.id)).acceptances).toBe(1);
    expect((await readCase(testApp, tokens.paolo, final.id)).acceptance?.signatureReference).toBe(final.acceptance?.signatureReference);
  });

  it('the acceptance endpoint has no update or delete verbs', async () => {
    const final = await accepted(await mariaAutoApproved());

    for (const method of ['put', 'patch', 'delete'] as const) {
      const response = await testApp.http()[method](v1(`/applications/${final.id}/offer-acceptance`)).set(bearer(tokens.paolo));
      expect([401, 403, 404, 405]).toContain(response.status);
    }
    expect((await stored(final.id)).acceptances).toBe(1);
  });
});

// ===========================================================================
// E-signature fault mode set when the API starts; the bureau is unaffected
// ===========================================================================

describe('simulated-e-signature: the e-signature fault mode set at start does not affect the other services', () => {
  it('E-signature in outage, bureau unaffected: the application is decided normally, and the acceptance is refused as unavailable with cause "outage"', async () => {
    const started = await createTestApp({ env: { SIM_E_SIGNATURE_MODE: 'outage', SIM_SERVICE_TIMEOUT_MS: String(SERVICE_TIMEOUT_MS) } });
    try {
      await clearApplications(started);
      started.clock.advanceSeconds(61);
      const paolo = (await signIn(started, STAFF.paolo.email, STAFF.paolo.console)).accessToken;

      const created = await submit(started, paolo, maria);
      const offer = await started.http().post(v1(`/applications/${created.id}/offer`)).set(bearer(paolo));
      const current = await readCase(started, paolo, created.id);
      const startedAt = Date.now();
      const response = await started
        .http()
        .post(v1(`/applications/${created.id}/offer-acceptance`))
        .set(bearer(paolo))
        .set('Idempotency-Key', randomUUID())
        .send(acceptance(current.version));
      const elapsedMs = Date.now() - startedAt;

      expect(created.status).toBe('AUTO_APPROVED');
      expect(created.decision.services.every((service) => service.availability === 'available')).toBe(true);
      expect(offer.status).toBe(201);
      const problem = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
      expect(problem.detail).toBe('E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly.');
      expect(elapsedMs).toBeLessThan(SERVICE_TIMEOUT_MS - 500);
      const read = await readCase(started, paolo, created.id);
      expect(read.status).toBe('AUTO_APPROVED');
      expect(read.acceptance ?? null).toBeNull();
    } finally {
      await started.app.close();
    }
  });
});
