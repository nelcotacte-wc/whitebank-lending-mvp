import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { KYC_AML_PORT, type KycAmlPort } from '@whitebank-lending-mvp/contracts';
import {
  type ApplicationDetail,
  type CaseResponse,
  NOT_APPROVABLE_TEXT,
  REVIEW_MESSAGES,
  REVIEW_REASON_TEXT,
} from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { v1 } from './support/api-paths';
import { clearApplications, PERSONAS, readCase, submit, type Applicant } from './support/decision-support';
import { expectProblem, invalidFields, type ProblemBody } from './support/problem';
import { bearer, setUserRole } from './support/tokens';
import { createTestApp, ownerConnection, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/** Task 4.4: the referral-recommendation Scenarios (and the role-access row for the recommendation), through the HTTP API only. */
const { maria, joel, nico, rafael } = PERSONAS;
const AMOUNT_RANGE_MESSAGE = 'Amount must be between ₱20,000.00 and ₱500,000.00.';
const TENOR_RANGE_MESSAGE = 'Tenor must be 6 to 36 months.';
const NO_TERMS_MESSAGE = 'There are no recommended terms to approve. Make a counter-offer or recommend a decline.';
const NOTE = 'Lower instalment fits his take-home pay.';
/** Maria with a take-home pay too small to support the product minimum: REF_DTI and no recommended amount. */
const MARIA_LOW_INCOME: Applicant = { ...maria, declaredMonthlyIncome: '4000.00', verifiedMonthlyIncome: '4000.00' };

let testApp: TestApp;
let faults: SimulatedServiceFaults;
const tokens = {} as Record<'paolo' | 'rina' | 'ben' | 'marco' | 'ella' | 'leo', string>;

beforeAll(async () => {
  testApp = await createTestApp({ env: { SIM_SERVICE_TIMEOUT_MS: '200' } });
  await resetAndSeed(testApp.app);
  faults = testApp.app.get(SimulatedServiceFaults);
  for (const [key, user] of Object.entries(STAFF)) {
    testApp.clock.advanceSeconds(61);
    tokens[key as keyof typeof tokens] = (await signIn(testApp, user.email, user.console)).accessToken;
  }
}, 120_000);

beforeEach(async () => {
  faults.setMode('credit_bureau', 'normal');
  faults.setMode('kyc_aml', 'normal');
  await clearApplications(testApp);
});

afterAll(async () => {
  faults.setMode('credit_bureau', 'normal');
  faults.setMode('kyc_aml', 'normal');
  await testApp.app.close();
});

function recommend(id: string, body: Record<string, unknown>, options: { token?: string; key?: string | null } = {}): Promise<Response> {
  const token = options.token ?? tokens.paolo;
  const key = options.key === undefined ? randomUUID() : options.key;
  const call = testApp.http().post(v1(`/applications/${id}/recommendation`)).set(bearer(token));
  return Promise.resolve(key === null ? call.send(body) : call.set('Idempotency-Key', key).send(body));
}

const counterOffer = (version: number, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  version,
  decision: 'counter_offer',
  amount: '120000.00',
  tenorMonths: 36,
  reasonCode: 'RVW_AFFORDABILITY',
  note: NOTE,
  ...overrides,
});

const decline = (version: number, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  version,
  decision: 'decline',
  reasonCode: 'RVW_AFFORDABILITY',
  note: 'The debt burden is too heavy for the stated income.',
  ...overrides,
});

const approve = (version: number, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  version,
  decision: 'approve',
  ...overrides,
});

/**
 * Makes Rina Aquino a second loan officer for the duration of one test and signs her in again, because a
 * session minted for another role is refused. Returns her new token and a function that restores her.
 */
async function rinaAsSecondOfficer(): Promise<{ token: string; restore: () => Promise<void> }> {
  await setUserRole(testApp, SEED_IDS.staff.rinaAquino, 'loan_officer');
  testApp.clock.advanceSeconds(61);
  const token = (await signIn(testApp, STAFF.rina.email, STAFF.rina.console)).accessToken;
  return { token, restore: () => setUserRole(testApp, SEED_IDS.staff.rinaAquino, 'approver') };
}

function expectFieldError(problem: ProblemBody, field: string, message?: string): void {
  expect(invalidFields(problem)).toContain(field);
  if (message !== undefined) {
    expect(problem.errors).toContainEqual({ field, message });
  }
}

interface Stored {
  readonly status: string;
  readonly version: number;
  readonly history: number;
  readonly recommendations: number;
}

/** What is stored for one case, read as the owner so a refused call can be shown to have changed nothing. */
async function stored(id: string): Promise<Stored> {
  const connection = await ownerConnection(testApp.app);
  const [app]: { status: string; version: number }[] = await connection.query('SELECT status, version FROM applications WHERE id = $1', [id]);
  const [events]: { n: number }[] = await connection.query('SELECT count(*)::int AS n FROM case_events WHERE application_id = $1', [id]);
  const [recs]: { n: number }[] = await connection.query('SELECT count(*)::int AS n FROM recommendations WHERE application_id = $1', [id]);
  return { status: app?.status ?? 'MISSING', version: Number(app?.version), history: events?.n ?? -1, recommendations: recs?.n ?? -1 };
}

async function expectUnchanged(id: string, before: Stored): Promise<void> {
  expect(await stored(id)).toEqual(before);
}

async function referred(applicant: Applicant): Promise<ApplicationDetail> {
  const detail = await submit(testApp, tokens.paolo, applicant);
  expect(detail.status).toBe('REFERRED');
  return detail;
}

describe('referral-recommendation: a loan officer recommends on a referred case', () => {
  it("F2: Joel Reyes's counter-offer of 120000.00 over 36 months is 200 and the case is RECOMMENDED with the recommendation, reason and note", async () => {
    const joelCase = await referred(joel);
    expect(joelCase.decision.recommendedTerms).toEqual(expect.objectContaining({ amount: '160000.00', tenorMonths: 24 }));

    const response = await recommend(joelCase.id, counterOffer(joelCase.version));

    expect(response.status).toBe(200);
    const detail = (response.body as CaseResponse).case;
    expect(detail.status).toBe('RECOMMENDED');
    expect(detail.version).toBeGreaterThan(joelCase.version);
    expect(detail.recommendations).toHaveLength(1);
    expect(detail.recommendations?.[0]).toMatchObject({
      sequence: 1,
      decision: 'counter_offer',
      amount: '120000.00',
      tenorMonths: 36,
      matchesAutomated: false,
      reasonCode: 'RVW_AFFORDABILITY',
      reasonText: "Affordability: a lower instalment fits the applicant's income.",
      note: NOTE,
      recommender: { displayName: STAFF.paolo.name, roleLabel: 'Loan officer' },
    });
  });

  it('F2: the newest history entry is "Referred for review to Recommended" by Paolo Tan, Loan officer, naming the counter-offer and the reason code', async () => {
    const joelCase = await referred(joel);

    await recommend(joelCase.id, counterOffer(joelCase.version));

    const [newest] = (await readCase(testApp, tokens.paolo, joelCase.id)).history;
    expect(newest).toMatchObject({
      fromStatus: 'REFERRED',
      toStatus: 'RECOMMENDED',
      actor: { kind: 'staff', displayName: STAFF.paolo.name, roleLabel: 'Loan officer' },
    });
    expect(newest?.reason).toContain('counter-offer');
    expect(newest?.reason).toContain('120,000.00');
    expect(newest?.reason).toContain('36 months');
    expect(newest?.reason).toContain('RVW_AFFORDABILITY');
  });

  it('the stored recommendation names the signed-in officer as the recommender and keeps the amount to the centavo', async () => {
    const joelCase = await referred(joel);

    await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '119999.99' }));

    const rows = await (await ownerConnection(testApp.app)).query(
      'SELECT recommender_id, amount::text AS amount, tenor_months, decision FROM recommendations WHERE application_id = $1',
      [joelCase.id],
    );
    expect(rows).toEqual([{ recommender_id: SEED_IDS.staff.paoloTan, amount: '119999.99', tenor_months: 36, decision: 'counter_offer' }]);
  });

  it('a recommendation moves the case out of the loan officer list as REFERRED and into the approver list as RECOMMENDED', async () => {
    const joelCase = await referred(joel);

    await recommend(joelCase.id, counterOffer(joelCase.version));

    const approverView = await readCase(testApp, tokens.rina, joelCase.id);
    expect(approverView.status).toBe('RECOMMENDED');
    expect(approverView.recommendations).toHaveLength(1);
  });

  it('Approving the recommended terms needs no reason: Rafael Gomez is RECOMMENDED with "Approve 480000.00 over 36 months", marked as matching the automated recommendation', async () => {
    const rafaelCase = await referred(rafael);
    expect(rafaelCase.decision.reasons.map((reason) => reason.code)).toContain('REF_ABOVE_AUTO_LIMIT');
    expect(rafaelCase.decision.recommendedTerms).toEqual(expect.objectContaining({ amount: '480000.00', tenorMonths: 36 }));

    const response = await recommend(rafaelCase.id, approve(rafaelCase.version));

    expect(response.status).toBe(200);
    const detail = (response.body as CaseResponse).case;
    expect(detail.status).toBe('RECOMMENDED');
    expect(detail.recommendations?.[0]).toMatchObject({
      decision: 'approve',
      amount: '480000.00',
      tenorMonths: 36,
      matchesAutomated: true,
      reasonCode: null,
      note: null,
    });
  });

  it('an approval may carry a reason code and a note and keeps them', async () => {
    const rafaelCase = await referred(rafael);

    const response = await recommend(rafaelCase.id, approve(rafaelCase.version, { reasonCode: 'RVW_OTHER', note: 'Checked the payslips.' }));

    expect(response.status).toBe(200);
    expect((response.body as CaseResponse).case.recommendations?.[0]).toMatchObject({ reasonCode: 'RVW_OTHER', note: 'Checked the payslips.', matchesAutomated: true });
  });

  it('Recommending a decline: Nico Villareal is RECOMMENDED with "Decline", its reason and note, and no amount or tenor', async () => {
    const nicoCase = await referred(nico);
    expect(nicoCase.decision.reasons.map((reason) => reason.code)).toContain('REF_DTI');

    const response = await recommend(nicoCase.id, decline(nicoCase.version));

    expect(response.status).toBe(200);
    const detail = (response.body as CaseResponse).case;
    expect(detail.status).toBe('RECOMMENDED');
    expect(detail.recommendations?.[0]).toMatchObject({
      decision: 'decline',
      amount: null,
      tenorMonths: null,
      matchesAutomated: false,
      reasonCode: 'RVW_AFFORDABILITY',
      note: 'The debt burden is too heavy for the stated income.',
    });
  });

  it('the note is stored without the spaces around it', async () => {
    const nicoCase = await referred(nico);

    const response = await recommend(nicoCase.id, decline(nicoCase.version, { note: '   too much debt   ' }));

    expect((response.body as CaseResponse).case.recommendations?.[0]?.note).toBe('too much debt');
  });
});

describe('referral-recommendation: an override needs a reason code and a note', () => {
  it('Counter-offer without a reason: 422 with field errors for reasonCode and note, and the case is still REFERRED at the same version with no new history', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, { version: joelCase.version, decision: 'counter_offer', amount: '120000.00', tenorMonths: 36 });

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expectFieldError(problem, 'reasonCode', REVIEW_MESSAGES.overrideReasonRequired);
    expectFieldError(problem, 'note', REVIEW_MESSAGES.overrideReasonRequired);
    expect(REVIEW_MESSAGES.overrideReasonRequired).toBe('Give a reason and a note when the recommendation differs from the automated recommendation.');
    await expectUnchanged(joelCase.id, before);
    expect(before).toMatchObject({ status: 'REFERRED', version: joelCase.version, recommendations: 0 });
  });

  it.each([
    ['only spaces', '   '],
    ['an empty string', ''],
    ['only line breaks and tabs', '\n\t \n'],
  ])('Decline with a reason code but an empty note (%s): 422 with a field error for note', async (_label, note) => {
    const nicoCase = await referred(nico);
    const before = await stored(nicoCase.id);

    const response = await recommend(nicoCase.id, decline(nicoCase.version, { reasonCode: 'RVW_POLICY', note }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'note');
    await expectUnchanged(nicoCase.id, before);
  });

  it('a decline with a note but no reason code is 422 with a field error for reasonCode only', async () => {
    const nicoCase = await referred(nico);

    const response = await recommend(nicoCase.id, decline(nicoCase.version, { reasonCode: undefined }));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(problem)).toEqual(['reasonCode']);
  });

  it('a null reason code and a null note are treated as not sent: 422 for both', async () => {
    const nicoCase = await referred(nico);

    const response = await recommend(nicoCase.id, decline(nicoCase.version, { reasonCode: null, note: null }));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(problem).sort()).toEqual(['note', 'reasonCode']);
  });

  it.each(['RVW_GUT_FEEL', 'rvw_policy', 'RVW_', '', 'REF_DTI', 'KO_SANCTIONS'])(
    'Unknown reason code "%s" on a counter-offer: 422 with a field error for reasonCode and nothing stored',
    async (reasonCode) => {
      const joelCase = await referred(joel);
      const before = await stored(joelCase.id);

      const response = await recommend(joelCase.id, counterOffer(joelCase.version, { reasonCode }));

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'reasonCode');
      await expectUnchanged(joelCase.id, before);
    },
  );

  it('a reason code sent as a number is 422 with a field error for reasonCode', async () => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { reasonCode: 7 }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'reasonCode');
  });

  it.each(['RVW_AFFORDABILITY', 'RVW_CREDIT_HISTORY', 'RVW_INCOME_EVIDENCE', 'RVW_POLICY', 'RVW_OTHER'] as const)(
    'Reason codes read plainly: %s is accepted and shows the fixed wording',
    async (reasonCode) => {
      const joelCase = await referred(joel);

      const response = await recommend(joelCase.id, counterOffer(joelCase.version, { reasonCode }));

      expect(response.status).toBe(200);
      expect((response.body as CaseResponse).case.recommendations?.[0]?.reasonText).toBe(REVIEW_REASON_TEXT[reasonCode]);
    },
  );

  it('Reason codes read plainly: the five wordings are the ones in the Scenario', () => {
    expect(REVIEW_REASON_TEXT).toEqual({
      RVW_AFFORDABILITY: "Affordability: a lower instalment fits the applicant's income.",
      RVW_CREDIT_HISTORY: 'Credit history: the bureau file calls for a more cautious amount.',
      RVW_INCOME_EVIDENCE: 'Income evidence: the verified income does not support the terms.',
      RVW_POLICY: "Lending policy: the case is outside the bank's policy.",
      RVW_OTHER: 'Other: see the note.',
    });
  });

  it('a note of exactly 1000 characters is accepted', async () => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { note: 'n'.repeat(1000) }));

    expect(response.status).toBe(200);
  });

  it('a note of 1001 characters is 422 with a field error for note and nothing stored', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { note: 'n'.repeat(1001) }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'note');
    await expectUnchanged(joelCase.id, before);
  });

  it('a note sent as a number is 422 with a field error for note', async () => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { note: 12345 }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'note');
  });
});

describe('referral-recommendation: a counter-offer stays within the product and the request', () => {
  it('Counter-offer above the requested amount: 210000.00 against 200000.00 is 422 with the exact message', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '210000.00', tenorMonths: 24 }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'amount', "A counter-offer can't be more than the amount requested (₱200,000.00).");
    await expectUnchanged(joelCase.id, before);
  });

  it('a counter-offer one centavo above the requested amount is refused', async () => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '200000.01', tenorMonths: 24 }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'amount', "A counter-offer can't be more than the amount requested (₱200,000.00).");
  });

  it('a counter-offer exactly equal to the requested amount is accepted', async () => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '200000.00', tenorMonths: 24 }));

    expect(response.status).toBe(200);
    expect((response.body as CaseResponse).case.recommendations?.[0]?.amount).toBe('200000.00');
  });

  it('Counter-offer below the product minimum: 19999.99 is 422 with the exact range message', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '19999.99' }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'amount', AMOUNT_RANGE_MESSAGE);
    await expectUnchanged(joelCase.id, before);
  });

  it('a counter-offer of exactly the product minimum 20000.00 over 6 months is accepted', async () => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '20000.00', tenorMonths: 6 }));

    expect(response.status).toBe(200);
    expect((response.body as CaseResponse).case.recommendations?.[0]).toMatchObject({ amount: '20000.00', tenorMonths: 6 });
  });

  it('a counter-offer above the product maximum is 422 with the range message, even for a case that requested the maximum', async () => {
    const rafaelCase = await referred(rafael);

    const response = await recommend(rafaelCase.id, counterOffer(rafaelCase.version, { amount: '500000.01' }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'amount', AMOUNT_RANGE_MESSAGE);
  });

  it.each([0, 5, 37, 48, -1])('Counter-offer tenor outside 6 to 36 months: %s months is 422 with the exact message', async (tenorMonths) => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { tenorMonths }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'tenorMonths', TENOR_RANGE_MESSAGE);
    await expectUnchanged(joelCase.id, before);
  });

  it.each([6, 36])('a counter-offer tenor of %s months, the limit itself, is accepted', async (tenorMonths) => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { tenorMonths }));

    expect(response.status).toBe(200);
  });

  it.each<[unknown, string]>([['36', 'a string'], [36.5, 'a fraction'], [null, 'null']])(
    'a counter-offer tenor of %p (%s) is 422 with a field error for tenorMonths',
    async (tenorMonths) => {
      const joelCase = await referred(joel);

      const response = await recommend(joelCase.id, counterOffer(joelCase.version, { tenorMonths }));

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'tenorMonths');
    },
  );

  it('Counter-offer equal to the recommended terms: 160000.00 over 24 months is 422 with a field error for decision', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '160000.00', tenorMonths: 24 }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'decision', 'These are the recommended terms. Choose Approve instead.');
    await expectUnchanged(joelCase.id, before);
  });

  it('a counter-offer that differs from the recommended terms only by tenor is accepted', async () => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '160000.00', tenorMonths: 36 }));

    expect(response.status).toBe(200);
  });

  it('a counter-offer that differs from the recommended terms only by one centavo is accepted', async () => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '159999.99', tenorMonths: 24 }));

    expect(response.status).toBe(200);
  });

  it('Amount sent as a number: the JSON number 120000 is 422 with a field error for amount', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: 120000 }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'amount');
    await expectUnchanged(joelCase.id, before);
  });

  it.each(['120000.001', '1e5', '-120000.00', '120,000.00', ' 120000.00', 'abc', '120000.'])(
    'an amount of "%s" is not a decimal string with at most two decimal places: 422 with a field error for amount',
    async (amount) => {
      const joelCase = await referred(joel);

      const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount }));

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'amount');
    },
  );

  it.each([
    ['amount missing', { amount: undefined }, 'amount'],
    ['tenor missing', { tenorMonths: undefined }, 'tenorMonths'],
  ])('a counter-offer with %s is 422 with a field error for the missing term', async (_label, overrides, field) => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, overrides));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), field);
  });

  it.each([
    ['an approval', (version: number) => approve(version, { amount: '120000.00' }), 'amount'],
    ['an approval', (version: number) => approve(version, { tenorMonths: 36 }), 'tenorMonths'],
    ['a decline', (version: number) => decline(version, { amount: '120000.00' }), 'amount'],
  ])('%s that carries a term the officer may not set is 422 with a field error for %s', async (_label, build, field) => {
    const nicoCase = await referred(nico);

    const response = await recommend(nicoCase.id, build(nicoCase.version));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), field);
  });
});

describe('referral-recommendation: malformed requests', () => {
  it.each([
    ['no decision', { decision: undefined }],
    ['an unknown decision', { decision: 'maybe' }],
    ['a decision in the wrong case', { decision: 'Approve' }],
  ])('%s is 422 with a field error for decision', async (_label, overrides) => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, { version: joelCase.version, ...overrides });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'decision');
  });

  it.each([
    ['missing', undefined],
    ['zero', 0],
    ['negative', -3],
    ['a fraction', 2.5],
    ['a string', '3'],
  ])('a version that is %s is 422 with a field error for version', async (_label, version) => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, { version, decision: 'decline', reasonCode: 'RVW_POLICY', note: 'x' });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'version');
    await expectUnchanged(joelCase.id, before);
  });

  it('an empty body is 422', async () => {
    const joelCase = await referred(joel);

    const response = await recommend(joelCase.id, {});

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(problem)).toEqual(expect.arrayContaining(['version', 'decision']));
  });

  it('a case id that is not a UUID is 422', async () => {
    const response = await recommend('not-a-uuid', decline(1));

    expectProblem(response, 422, 'VALIDATION_FAILED');
  });

  it('a case id that does not exist is 404', async () => {
    const response = await recommend(randomUUID(), decline(1));

    expectProblem(response, 404, 'NOT_FOUND');
  });

  it('a 422 does not use up the idempotency key: the same key then works with a valid body', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();

    const refused = await recommend(joelCase.id, counterOffer(joelCase.version, { reasonCode: undefined }), { key });
    const accepted = await recommend(joelCase.id, counterOffer(joelCase.version), { key });

    expectProblem(refused, 422, 'VALIDATION_FAILED');
    expect(accepted.status).toBe(200);
    expect(accepted.headers['idempotent-replayed']).toBeUndefined();
  });
});

describe('referral-recommendation: only a priced and screened case can be recommended for approval', () => {
  it('Case referred because the bureau was unavailable: approval is 409 NOT_APPROVABLE with the exact detail and nothing stored', async () => {
    faults.setMode('credit_bureau', 'outage');
    const mariaCase = await referred(maria);
    expect(mariaCase.decision.reasons.map((reason) => reason.code)).toEqual(['REF_BUREAU_UNAVAILABLE']);
    expect(mariaCase.decision.grade).toBeNull();
    const before = await stored(mariaCase.id);

    const response = await recommend(mariaCase.id, approve(mariaCase.version));

    const problem = expectProblem(response, 409, 'NOT_APPROVABLE');
    expect(problem.detail).toBe(
      "This case has no risk grade because the credit bureau was unavailable, so it can't be priced or approved yet. Re-check the credit bureau once it is back, or recommend a decline.",
    );
    await expectUnchanged(mariaCase.id, before);
  });

  it('Case referred because the bureau was unavailable: a counter-offer is 409 NOT_APPROVABLE with the same detail', async () => {
    faults.setMode('credit_bureau', 'outage');
    const mariaCase = await referred(maria);

    const response = await recommend(mariaCase.id, counterOffer(mariaCase.version, { amount: '100000.00', tenorMonths: 12 }));

    expect(expectProblem(response, 409, 'NOT_APPROVABLE').detail).toBe(NOT_APPROVABLE_TEXT.no_grade);
  });

  it('Case referred because the bureau was unavailable: a decline with a reason code and note is accepted', async () => {
    faults.setMode('credit_bureau', 'outage');
    const mariaCase = await referred(maria);

    const response = await recommend(mariaCase.id, decline(mariaCase.version, { reasonCode: 'RVW_CREDIT_HISTORY', note: 'No bureau file to rely on.' }));

    expect(response.status).toBe(200);
    expect((response.body as CaseResponse).case.status).toBe('RECOMMENDED');
    expect((response.body as CaseResponse).case.recommendations?.[0]).toMatchObject({ decision: 'decline', amount: null });
  });

  it('a decline on an unavailable-bureau case still needs a reason code and a note', async () => {
    faults.setMode('credit_bureau', 'outage');
    const mariaCase = await referred(maria);

    const response = await recommend(mariaCase.id, { version: mariaCase.version, decision: 'decline' });

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(problem).sort()).toEqual(['note', 'reasonCode']);
  });

  it('a bureau timeout (not only an outage) is not approvable either', async () => {
    faults.setMode('credit_bureau', 'timeout');
    const mariaCase = await referred(maria);

    const response = await recommend(mariaCase.id, approve(mariaCase.version));

    expect(expectProblem(response, 409, 'NOT_APPROVABLE').detail).toBe(NOT_APPROVABLE_TEXT.no_grade);
  });

  it('Case referred because KYC/AML was unavailable: approval is 409 NOT_APPROVABLE and the detail says the sanctions screening did not run', async () => {
    faults.setMode('kyc_aml', 'outage');
    const mariaCase = await referred(maria);
    expect(mariaCase.decision.reasons.map((reason) => reason.code)).toEqual(['REF_KYC_AML_UNAVAILABLE']);
    expect(mariaCase.decision.score).toBe(742);
    expect(mariaCase.decision.grade).toBe('A');
    const before = await stored(mariaCase.id);

    const response = await recommend(mariaCase.id, approve(mariaCase.version));

    const problem = expectProblem(response, 409, 'NOT_APPROVABLE');
    expect(problem.detail).toBe(
      "The sanctions screening did not run because the KYC/AML service was unavailable, so this case can't be approved yet. Re-check KYC/AML once it is back, or recommend a decline.",
    );
    await expectUnchanged(mariaCase.id, before);
  });

  it('Case referred because KYC/AML was unavailable: a counter-offer is refused and a decline is accepted', async () => {
    faults.setMode('kyc_aml', 'outage');
    const mariaCase = await referred(maria);

    const refused = await recommend(mariaCase.id, counterOffer(mariaCase.version, { amount: '100000.00', tenorMonths: 12 }));
    const accepted = await recommend(mariaCase.id, decline(mariaCase.version));

    expectProblem(refused, 409, 'NOT_APPROVABLE');
    expect(accepted.status).toBe(200);
  });

  it('with the bureau and KYC/AML both down, the answer is the no-grade detail', async () => {
    faults.setMode('credit_bureau', 'outage');
    faults.setMode('kyc_aml', 'outage');
    const mariaCase = await referred(maria);

    const response = await recommend(mariaCase.id, approve(mariaCase.version));

    expect(expectProblem(response, 409, 'NOT_APPROVABLE').detail).toBe(NOT_APPROVABLE_TEXT.no_grade);
  });

  describe('identity not verified (the KYC/AML port is overridden to say so)', () => {
    let spy: jest.SpyInstance;

    beforeEach(() => {
      const kycAdapter = testApp.app.get<KycAmlPort>(KYC_AML_PORT);
      const original = kycAdapter.screen.bind(kycAdapter);
      spy = jest
        .spyOn(kycAdapter, 'screen')
        .mockImplementation(async (request, options) => ({ ...(await original(request, options)), identityVerified: false }));
    });

    afterEach(() => {
      spy.mockRestore();
    });

    it('Case whose identity was not verified: a counter-offer is 409 NOT_APPROVABLE and the detail says the identity was not verified', async () => {
      const mariaCase = await referred(maria);
      expect(mariaCase.decision.reasons.map((reason) => reason.code)).toEqual(['REF_IDENTITY_NOT_VERIFIED']);
      const before = await stored(mariaCase.id);

      const response = await recommend(mariaCase.id, counterOffer(mariaCase.version, { amount: '100000.00', tenorMonths: 12 }));

      const problem = expectProblem(response, 409, 'NOT_APPROVABLE');
      expect(problem.detail).toMatch(/identity was not verified/i);
      await expectUnchanged(mariaCase.id, before);
    });

    it('Case whose identity was not verified: an approval is refused with 409 NOT_APPROVABLE too', async () => {
      const mariaCase = await referred(maria);

      const response = await recommend(mariaCase.id, approve(mariaCase.version));

      expect(expectProblem(response, 409, 'NOT_APPROVABLE').detail).toBe(NOT_APPROVABLE_TEXT.identity_not_verified);
    });

    it('Case whose identity was not verified: a decline is accepted', async () => {
      const mariaCase = await referred(maria);

      const response = await recommend(mariaCase.id, decline(mariaCase.version, { reasonCode: 'RVW_POLICY', note: 'Identity could not be confirmed.' }));

      expect(response.status).toBe(200);
    });
  });

  it('No recommended terms to approve: Maria with income 4000.00 is REF_DTI with no recommended amount, and approval is 422 with a field error for decision', async () => {
    const mariaCase = await referred(MARIA_LOW_INCOME);
    expect(mariaCase.decision.reasons.map((reason) => reason.code)).toContain('REF_DTI');
    expect(mariaCase.decision.recommendedTerms?.amount ?? null).toBeNull();
    const before = await stored(mariaCase.id);

    const response = await recommend(mariaCase.id, approve(mariaCase.version));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'decision', NO_TERMS_MESSAGE);
    await expectUnchanged(mariaCase.id, before);
  });

  it('with no recommended terms, a counter-offer within the product and the request is accepted', async () => {
    const mariaCase = await referred(MARIA_LOW_INCOME);

    const response = await recommend(mariaCase.id, counterOffer(mariaCase.version, { amount: '20000.00', tenorMonths: 36 }));

    expect(response.status).toBe(200);
  });

  it('with no recommended terms, a decline is accepted', async () => {
    const mariaCase = await referred(MARIA_LOW_INCOME);

    const response = await recommend(mariaCase.id, decline(mariaCase.version));

    expect(response.status).toBe(200);
  });
});

describe('referral-recommendation: only a loan officer recommends, from REFERRED, on the current version', () => {
  it('Approver tries to recommend: Rina Aquino gets 403 ROLE_NOT_ALLOWED and the case is unchanged', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version), { token: tokens.rina });

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    await expectUnchanged(joelCase.id, before);
  });

  it.each([
    ['Ben Castro (approver)', 'ben'],
    ['Marco Bautista (loan operations)', 'marco'],
    ['Ella Reyes (loan operations supervisor)', 'ella'],
    ['Leo Santiago (tenant administrator)', 'leo'],
  ] as const)('%s is refused 403 ROLE_NOT_ALLOWED and nothing is stored', async (_label, who) => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version), { token: tokens[who] });

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    await expectUnchanged(joelCase.id, before);
  });

  it('a refused role does not use up the idempotency key', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();

    const refused = await recommend(joelCase.id, counterOffer(joelCase.version), { token: tokens.rina, key });
    const accepted = await recommend(joelCase.id, counterOffer(joelCase.version), { key });

    expectProblem(refused, 403, 'ROLE_NOT_ALLOWED');
    expect(accepted.status).toBe(200);
    expect(accepted.headers['idempotent-replayed']).toBeUndefined();
  });

  it('a request with no session is 401 and nothing is stored', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await testApp
      .http()
      .post(v1(`/applications/${joelCase.id}/recommendation`))
      .set('Idempotency-Key', randomUUID())
      .send(counterOffer(joelCase.version));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    await expectUnchanged(joelCase.id, before);
  });

  it('Recommending on an auto-approved case: Maria Santos gets 409 INVALID_STATUS_TRANSITION and nothing is stored', async () => {
    const mariaCase = await submit(testApp, tokens.paolo, maria);
    expect(mariaCase.status).toBe('AUTO_APPROVED');
    const before = await stored(mariaCase.id);

    const response = await recommend(mariaCase.id, counterOffer(mariaCase.version, { amount: '100000.00', tenorMonths: 12 }));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    await expectUnchanged(mariaCase.id, before);
  });

  it('recommending on an auto-declined case is 409 INVALID_STATUS_TRANSITION', async () => {
    const declined = await submit(testApp, tokens.paolo, PERSONAS.ramon);
    expect(declined.status).toBe('AUTO_DECLINED');

    const response = await recommend(declined.id, decline(declined.version));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
  });

  it('a second recommendation on an already RECOMMENDED case (new key) is 409 INVALID_STATUS_TRANSITION and the case keeps one recommendation', async () => {
    const joelCase = await referred(joel);
    const first = await recommend(joelCase.id, counterOffer(joelCase.version));
    const newVersion = (first.body as CaseResponse).case.version;

    const second = await recommend(joelCase.id, counterOffer(newVersion, { amount: '130000.00' }));

    expectProblem(second, 409, 'INVALID_STATUS_TRANSITION');
    expect((await stored(joelCase.id)).recommendations).toBe(1);
  });

  it('a stale version on an already RECOMMENDED case is 409 CONCURRENT_UPDATE: the version is checked before the status (design D2)', async () => {
    const joelCase = await referred(joel);
    await recommend(joelCase.id, counterOffer(joelCase.version));
    const before = await stored(joelCase.id);

    const second = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '130000.00' }));

    expectProblem(second, 409, 'CONCURRENT_UPDATE');
    await expectUnchanged(joelCase.id, before);
  });

  it('a refused status check wins over the role-allowed body being invalid: the status error comes first', async () => {
    const mariaCase = await submit(testApp, tokens.paolo, maria);

    const response = await recommend(mariaCase.id, { version: mariaCase.version, decision: 'counter_offer' });

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
  });

  it('Recommending from a stale page: a version one behind is 409 CONCURRENT_UPDATE telling the officer to reload, and nothing is stored', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);
    const staleVersion = joelCase.version - 1;
    expect(staleVersion).toBeGreaterThanOrEqual(1);

    const response = await recommend(joelCase.id, counterOffer(staleVersion));

    const problem = expectProblem(response, 409, 'CONCURRENT_UPDATE');
    expect(problem.detail.toLowerCase()).toContain('reload');
    await expectUnchanged(joelCase.id, before);
  });

  it('a version ahead of the case is 409 CONCURRENT_UPDATE as well', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version + 1));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    await expectUnchanged(joelCase.id, before);
  });

  it('Client tries to set the recommender: an extra field recommenderId is 422 with a field error for recommenderId and nothing is stored', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { recommenderId: SEED_IDS.staff.rinaAquino }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'recommenderId');
    await expectUnchanged(joelCase.id, before);
  });

  it.each(['tenantId', 'status', 'matchesAutomated', 'sequence', 'applicationId', 'idempotencyKey'])(
    'any other unknown field (%s) is 422 and nothing is stored',
    async (field) => {
      const joelCase = await referred(joel);
      const before = await stored(joelCase.id);

      const response = await recommend(joelCase.id, counterOffer(joelCase.version, { [field]: 'x' }));

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), field);
      await expectUnchanged(joelCase.id, before);
    },
  );
});

describe('referral-recommendation: recommending is idempotent', () => {
  it('Same recommendation sent twice: the second is 200 with the same recommendation and Idempotent-Replayed true; one recommendation and one history entry', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();
    const body = counterOffer(joelCase.version);

    const first = await recommend(joelCase.id, body, { key });
    const second = await recommend(joelCase.id, body, { key });

    expect(first.status).toBe(200);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(second.status).toBe(200);
    expect(second.headers['idempotent-replayed']).toBe('true');
    const original = (first.body as CaseResponse).case.recommendations;
    expect((second.body as CaseResponse).case.recommendations).toEqual(original);
    expect((second.body as CaseResponse).case.status).toBe('RECOMMENDED');
    const detail = await readCase(testApp, tokens.paolo, joelCase.id);
    expect(detail.recommendations).toHaveLength(1);
    expect(detail.history.filter((entry) => entry.fromStatus === 'REFERRED' && entry.toStatus === 'RECOMMENDED')).toHaveLength(1);
  });

  it('a replay does not bump the case version', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();
    const body = counterOffer(joelCase.version);
    await recommend(joelCase.id, body, { key });
    const after = await stored(joelCase.id);

    await recommend(joelCase.id, body, { key });
    await recommend(joelCase.id, body, { key });

    await expectUnchanged(joelCase.id, after);
  });

  it('a replay after the case moved on still answers with the original recommendation, not a status error', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();
    const body = counterOffer(joelCase.version);
    await recommend(joelCase.id, body, { key });

    const replay = await recommend(joelCase.id, body, { key });

    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
  });

  it('Same key, different terms: 130000.00 against the stored 120000.00 is 409 IDEMPOTENCY_KEY_REUSED and nothing changes', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();
    await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '120000.00', tenorMonths: 36 }), { key });
    const after = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { amount: '130000.00', tenorMonths: 36 }), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    await expectUnchanged(joelCase.id, after);
    const [row] = await (await ownerConnection(testApp.app)).query('SELECT amount::text AS amount FROM recommendations WHERE application_id = $1', [joelCase.id]);
    expect(row.amount).toBe('120000.00');
  });

  it('the same key with only the note changed is 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();
    await recommend(joelCase.id, counterOffer(joelCase.version), { key });

    const response = await recommend(joelCase.id, counterOffer(joelCase.version, { note: 'A different note.' }), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
  });

  it('the same key with the decision changed to a decline is 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();
    await recommend(joelCase.id, counterOffer(joelCase.version), { key });

    const response = await recommend(joelCase.id, decline(joelCase.version), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
  });

  it('the same key and body sent by another user is 409 IDEMPOTENCY_KEY_REUSED and the original is untouched', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();
    const body = counterOffer(joelCase.version);
    await recommend(joelCase.id, body, { key });
    const after = await stored(joelCase.id);
    const second = await rinaAsSecondOfficer();
    try {
      const response = await recommend(joelCase.id, body, { key, token: second.token });

      expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    } finally {
      await second.restore();
    }
    await expectUnchanged(joelCase.id, after);
  });

  it('a key already used on one case is refused on another case with 409 IDEMPOTENCY_KEY_REUSED and the other case is unchanged', async () => {
    const joelCase = await referred(joel);
    const nicoCase = await referred(nico);
    const key = randomUUID();
    await recommend(joelCase.id, decline(joelCase.version), { key });
    const before = await stored(nicoCase.id);

    const response = await recommend(nicoCase.id, decline(nicoCase.version), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    await expectUnchanged(nicoCase.id, before);
  });

  it('Missing idempotency key: no header is 422 with a field error for Idempotency-Key and nothing is stored', async () => {
    const joelCase = await referred(joel);
    const before = await stored(joelCase.id);

    const response = await recommend(joelCase.id, counterOffer(joelCase.version), { key: null });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
    await expectUnchanged(joelCase.id, before);
  });

  it.each(['not-a-uuid', '12345', '', 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz', 'a1000000-0000-4000-8000-00000000030'])(
    'an Idempotency-Key of "%s" is not a UUID: 422 with a field error for Idempotency-Key and nothing is stored',
    async (key) => {
      const joelCase = await referred(joel);
      const before = await stored(joelCase.id);

      const response = await recommend(joelCase.id, counterOffer(joelCase.version), { key });

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
      await expectUnchanged(joelCase.id, before);
    },
  );

  it('two simultaneous sends of the same request store exactly one recommendation, and both answer 200', async () => {
    const joelCase = await referred(joel);
    const key = randomUUID();
    const body = counterOffer(joelCase.version);

    const [a, b] = await Promise.all([recommend(joelCase.id, body, { key }), recommend(joelCase.id, body, { key })]);

    expect([a.status, b.status]).toEqual([200, 200]);
    const replayed = [a, b].filter((response) => response.headers['idempotent-replayed'] === 'true');
    expect(replayed).toHaveLength(1);
    const after = await stored(joelCase.id);
    expect(after.recommendations).toBe(1);
    expect(after.history).toBe(joelCase.history.length + 1);
  });

  it('two officers racing with different keys: one wins with 200, the other gets a clear 409, and exactly one recommendation is stored', async () => {
    const joelCase = await referred(joel);
    const second = await rinaAsSecondOfficer();
    try {
      const [a, b] = await Promise.all([
        recommend(joelCase.id, counterOffer(joelCase.version, { amount: '120000.00' })),
        recommend(joelCase.id, counterOffer(joelCase.version, { amount: '130000.00' }), { token: second.token }),
      ]);

      const statuses = [a.status, b.status].sort();
      expect(statuses).toEqual([200, 409]);
      const loser = a.status === 409 ? a : b;
      expect((loser.body as ProblemBody).code).toBe('CONCURRENT_UPDATE');
      const after = await stored(joelCase.id);
      expect(after.recommendations).toBe(1);
      expect(after.history).toBe(joelCase.history.length + 1);
      expect(after.status).toBe('RECOMMENDED');
    } finally {
      await second.restore();
    }
  });
});

describe('referral-recommendation: recommendations cannot be changed through the API', () => {
  it('the recommendation endpoint has no update or delete verbs', async () => {
    const joelCase = await referred(joel);
    await recommend(joelCase.id, counterOffer(joelCase.version));

    for (const method of ['put', 'patch', 'delete'] as const) {
      const response = await testApp.http()[method](v1(`/applications/${joelCase.id}/recommendation`)).set(bearer(tokens.paolo));
      expect([401, 403, 404, 405]).toContain(response.status);
    }
    expect((await stored(joelCase.id)).recommendations).toBe(1);
  });
});
