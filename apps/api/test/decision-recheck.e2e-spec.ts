import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { CREDIT_BUREAU_PORT, KYC_AML_PORT, type CreditBureauPort, type KycAmlPort } from '@whitebank-lending-mvp/contracts';
import {
  type ApplicationDetail,
  type CaseResponse,
  IDEMPOTENT_REPLAYED_HEADER,
  NOT_APPROVABLE_TEXT,
  NotApprovableReason,
  type SimulatedServiceKey,
} from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { v1 } from './support/api-paths';
import { clearApplications, PERSONAS, readCase, replay, submit, type Applicant } from './support/decision-support';
import { expectProblem, invalidFields, type ProblemBody } from './support/problem';
import { bearer, setUserRole } from './support/tokens';
import { createTestApp, ownerConnection, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/**
 * AIM-27 task 4.4: the decision-recheck Scenarios (plus the referral-recommendation "Re-checked case becomes
 * approvable" and automated-decision "Replay of a re-checked decision" Scenarios) through the HTTP API only.
 * The role-access row is in access.e2e-spec.ts. Two Scenarios need a service answer no seeded applicant gives
 * (a bureau score of 577, an unverified identity); they are DB-backed service tests in
 * packages/base/src/decision-recheck/.
 */
const { maria, joel, ramon } = PERSONAS;
/** Short, as in automated-decision.e2e-spec.ts, so the timeout Scenario stays fast. */
const SERVICE_TIMEOUT_MS = 200;
const REPLAYED = IDEMPOTENT_REPLAYED_HEADER.toLowerCase();
const NOT_AVAILABLE_DETAIL = 'A re-check is only for a referred case whose decision recorded this simulated service as unavailable.';
const DECLINE_ONLY_DETAIL = "The re-check found a reason to decline this case, so it can't be approved. Recommend a decline.";

let testApp: TestApp;
let faults: SimulatedServiceFaults;
const tokens = {} as Record<'paolo' | 'rina' | 'ben' | 'marco' | 'ella' | 'leo', string>;

async function signInEveryone(): Promise<void> {
  for (const [key, user] of Object.entries(STAFF)) {
    testApp.clock.advanceSeconds(61);
    tokens[key as keyof typeof tokens] = (await signIn(testApp, user.email, user.console)).accessToken;
  }
}

beforeAll(async () => {
  testApp = await createTestApp({ env: { SIM_SERVICE_TIMEOUT_MS: String(SERVICE_TIMEOUT_MS) } });
  await resetAndSeed(testApp.app);
  faults = testApp.app.get(SimulatedServiceFaults);
  await signInEveryone();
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
  faults.setMode('credit_bureau', 'normal');
  faults.setMode('kyc_aml', 'normal');
}

// ---------------------------------------------------------------------------
// Calls and bodies
// ---------------------------------------------------------------------------

function recheck(
  id: string,
  body: Record<string, unknown>,
  options: { token?: string; key?: string | null } = {},
): Promise<Response> {
  const token = options.token ?? tokens.paolo;
  const key = options.key === undefined ? randomUUID() : options.key;
  const call = testApp.http().post(v1(`/applications/${id}/recheck`)).set(bearer(token));
  return Promise.resolve(key === null ? call.send(body) : call.set('Idempotency-Key', key).send(body));
}

const bureauOf = (version: number, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  service: 'credit_bureau',
  version,
  ...overrides,
});

const kycOf = (version: number, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  service: 'kyc_aml',
  version,
  ...overrides,
});

function recommend(id: string, body: Record<string, unknown>, token: string = tokens.paolo): Promise<Response> {
  return Promise.resolve(
    testApp.http().post(v1(`/applications/${id}/recommendation`)).set(bearer(token)).set('Idempotency-Key', randomUUID()).send(body),
  );
}

const decidedCase = (response: Response): ApplicationDetail => (response.body as CaseResponse).case;

// ---------------------------------------------------------------------------
// Case builders: a case is referred while a service is in outage, then the service is set back to normal
// ---------------------------------------------------------------------------

async function referredWith(applicant: Applicant, down: readonly SimulatedServiceKey[], cause: 'outage' | 'timeout' = 'outage'): Promise<ApplicationDetail> {
  for (const service of down) {
    faults.setMode(service, cause);
  }
  const detail = await submit(testApp, tokens.paolo, applicant);
  resetFaults();
  expect(detail.status).toBe('REFERRED');
  return detail;
}

/** Maria Santos, F1, referred on a bureau outage at version 3; the bureau is back. */
const mariaBureauOutage = (): Promise<ApplicationDetail> => referredWith(maria, ['credit_bureau']);

/** Maria Santos referred because both services were in outage; both are back. */
const mariaBothDown = (): Promise<ApplicationDetail> => referredWith(maria, ['credit_bureau', 'kyc_aml']);

async function recheckedOk(id: string, body: Record<string, unknown>): Promise<ApplicationDetail> {
  const response = await recheck(id, body);
  if (response.status !== 200) {
    throw new Error(`Set-up re-check failed with ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return decidedCase(response);
}

// ---------------------------------------------------------------------------
// What is stored, read as the owner, so a refused call can be shown to have changed nothing
// ---------------------------------------------------------------------------

interface Stored {
  readonly status: string;
  readonly version: number;
  readonly records: number;
  readonly rechecks: number;
  readonly history: number;
}

async function stored(id: string): Promise<Stored> {
  const connection = await ownerConnection(testApp.app);
  const [app]: { status: string; version: number }[] = await connection.query('SELECT status, version FROM applications WHERE id = $1', [id]);
  const [records]: { n: number; rechecks: number }[] = await connection.query(
    'SELECT count(*)::int AS n, count(rechecked_service)::int AS rechecks FROM decision_records WHERE application_id = $1',
    [id],
  );
  const [events]: { n: number }[] = await connection.query('SELECT count(*)::int AS n FROM case_events WHERE application_id = $1', [id]);
  return {
    status: app?.status ?? 'MISSING',
    version: Number(app?.version),
    records: records?.n ?? -1,
    rechecks: records?.rechecks ?? -1,
    history: events?.n ?? -1,
  };
}

async function expectUnchanged(id: string, before: Stored): Promise<void> {
  expect(await stored(id)).toEqual(before);
}

function expectFieldError(problem: ProblemBody, field: string): void {
  expect(invalidFields(problem)).toContain(field);
}

const codesOf = (reasons: readonly { code: string }[]): string[] => reasons.map((reason) => reason.code).sort();

/** Spies on both simulated ports; the caller restores them. */
function spyOnPorts(): { bureau: jest.SpyInstance; kyc: jest.SpyInstance; restore: () => void } {
  const bureau = jest.spyOn(testApp.app.get<CreditBureauPort>(CREDIT_BUREAU_PORT), 'getReport');
  const kyc = jest.spyOn(testApp.app.get<KycAmlPort>(KYC_AML_PORT), 'screen');
  return {
    bureau,
    kyc,
    restore: () => {
      bureau.mockRestore();
      kyc.mockRestore();
    },
  };
}

/** Makes Rina Aquino a second loan officer for one test and signs her in again; `restore` puts her role back. */
async function rinaAsSecondOfficer(): Promise<{ token: string; restore: () => Promise<void> }> {
  await setUserRole(testApp, SEED_IDS.staff.rinaAquino, 'loan_officer');
  testApp.clock.advanceSeconds(61);
  const token = (await signIn(testApp, STAFF.rina.email, STAFF.rina.console)).accessToken;
  return { token, restore: () => setUserRole(testApp, SEED_IDS.staff.rinaAquino, 'approver') };
}

/** The Manila calendar date of the test app's clock. */
function manilaToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(testApp.clock.now());
}

// ===========================================================================
// A loan officer re-checks the service that was unavailable
// ===========================================================================

describe('decision-recheck: a loan officer re-checks the service that was unavailable', () => {
  it('Bureau back, Maria Santos re-checked: 200, still REFERRED at version 4, and the newest record is the bureau re-check by Paolo Tan with score 742, grade A, AUTO_APPROVED, no reasons and terms 150000.00 over 24 months', async () => {
    const mariaCase = await mariaBureauOutage();
    expect(mariaCase.version).toBe(3);

    const response = await recheck(mariaCase.id, bureauOf(3));

    expect(response.status).toBe(200);
    const detail = decidedCase(response);
    expect(detail.status).toBe('REFERRED');
    expect(detail.version).toBe(4);
    expect(detail.currentDecision).toMatchObject({
      kind: 'recheck',
      recheckedService: 'credit_bureau',
      requestedBy: { displayName: STAFF.paolo.name, roleLabel: 'Loan officer' },
      score: 742,
      grade: 'A',
      outcome: 'AUTO_APPROVED',
      reasons: [],
      recommendedTerms: { amount: '150000.00', tenorMonths: 24 },
    });
    expect(detail.decisionRecords[0]).toMatchObject({ kind: 'recheck', recheckedService: 'credit_bureau', score: 742, grade: 'A', outcome: 'AUTO_APPROVED' });
  });

  it('Bureau back: the earlier record is unchanged, REFERRED with REF_BUREAU_UNAVAILABLE, no score and no grade', async () => {
    const mariaCase = await mariaBureauOutage();

    const detail = decidedCase(await recheck(mariaCase.id, bureauOf(mariaCase.version)));

    expect(detail.decision).toEqual(mariaCase.decision);
    expect(detail.decision).toMatchObject({ outcome: 'REFERRED', score: null, grade: null });
    expect(codesOf(detail.decision.reasons)).toEqual(['REF_BUREAU_UNAVAILABLE']);
    expect(detail.decisionRecords[1]).toMatchObject({ kind: 'automated', outcome: 'REFERRED', score: null, grade: null });
    expect(detail.decisionRecords[1]?.recordedAt).toBe(mariaCase.decision.recordedAt);
  });

  it('KYC/AML back: the newest record is a KYC/AML re-check with identity verified, no sanctions match, score 742, grade A and AUTO_APPROVED', async () => {
    const mariaCase = await referredWith(maria, ['kyc_aml']);
    expect(codesOf(mariaCase.decision.reasons)).toEqual(['REF_KYC_AML_UNAVAILABLE']);
    expect(mariaCase.decision).toMatchObject({ score: 742, grade: 'A' });

    const detail = decidedCase(await recheck(mariaCase.id, kycOf(mariaCase.version)));

    expect(detail.currentDecision).toMatchObject({ kind: 'recheck', recheckedService: 'kyc_aml', score: 742, grade: 'A', outcome: 'AUTO_APPROVED' });
    const kyc = detail.currentDecision.services.find((service) => service.service === 'kyc_aml');
    expect(kyc).toMatchObject({ availability: 'available', simulated: true });
    expect(kyc?.details).toMatchObject({ identityVerified: true });
    expect(JSON.stringify(kyc?.details)).not.toMatch(/entryName|SIMULATED WATCHLIST/);
  });

  it("KYC/AML back: the bureau result is the one stored in the earlier record, with the same time, and the bureau was not called again", async () => {
    const mariaCase = await referredWith(maria, ['kyc_aml']);
    const ports = spyOnPorts();

    try {
      const detail = decidedCase(await recheck(mariaCase.id, kycOf(mariaCase.version)));

      const earlierBureau = mariaCase.decision.services.find((service) => service.service === 'credit_bureau');
      const newBureau = detail.currentDecision.services.find((service) => service.service === 'credit_bureau');
      expect(newBureau).toEqual(earlierBureau);
      expect(newBureau?.at).toBe(earlierBureau?.at);
      expect(ports.bureau).not.toHaveBeenCalled();
      expect(ports.kyc).toHaveBeenCalledTimes(1);
    } finally {
      ports.restore();
    }
  });

  it('a bureau re-check calls the bureau alone: KYC/AML is not called and its stored result is carried over with its time', async () => {
    const mariaCase = await mariaBureauOutage();
    const ports = spyOnPorts();

    try {
      const detail = decidedCase(await recheck(mariaCase.id, bureauOf(mariaCase.version)));

      expect(ports.bureau).toHaveBeenCalledTimes(1);
      expect(ports.kyc).not.toHaveBeenCalled();
      const earlierKyc = mariaCase.decision.services.find((service) => service.service === 'kyc_aml');
      expect(detail.currentDecision.services.find((service) => service.service === 'kyc_aml')).toEqual(earlierKyc);
    } finally {
      ports.restore();
    }
  });

  it("Joel Reyes's re-check keeps his referral reasons: score 612, grade C, REFERRED, REF_THIN_FILE and REF_SCORE_BAND, terms 160000.00 over 24 months", async () => {
    const joelCase = await referredWith(joel, ['credit_bureau']);
    expect(codesOf(joelCase.decision.reasons)).toEqual(['REF_BUREAU_UNAVAILABLE']);

    const detail = decidedCase(await recheck(joelCase.id, bureauOf(joelCase.version)));

    expect(detail.status).toBe('REFERRED');
    expect(detail.currentDecision).toMatchObject({
      score: 612,
      grade: 'C',
      outcome: 'REFERRED',
      recommendedTerms: { amount: '160000.00', tenorMonths: 24 },
    });
    expect(codesOf(detail.currentDecision.reasons)).toEqual(['REF_SCORE_BAND', 'REF_THIN_FILE']);
  });

  it('Referred after a bureau timeout: the stored failure is a timeout and the re-check, with the bureau back, gives score 742 and grade A', async () => {
    const mariaCase = await referredWith(maria, ['credit_bureau'], 'timeout');
    const bureau = mariaCase.decision.services.find((service) => service.service === 'credit_bureau');
    expect(bureau).toMatchObject({ availability: 'unavailable', cause: 'timeout' });

    const detail = decidedCase(await recheck(mariaCase.id, bureauOf(mariaCase.version)));

    expect(detail.currentDecision).toMatchObject({ score: 742, grade: 'A' });
  });
});

// ===========================================================================
// A re-check changes only the re-checked service's result
// ===========================================================================

describe("decision-recheck: a re-check changes only the re-checked service's result", () => {
  afterEach(async () => {
    // The scorecards table refuses DELETE, so the owner resets the whole test database.
    await resetAndSeed(testApp.app);
  });

  it('Versions of the record it re-checks: with a scorecard v2 added since, the re-check names personal loan v1, rule set v1 and scorecard v1 and scores 742', async () => {
    const mariaCase = await mariaBureauOutage();
    expect(mariaCase.decision.versions.scorecard).toBe('v1');
    const owner = await ownerConnection(testApp.app);
    await owner.query(
      `INSERT INTO scorecards (id, tenant_id, loan_product_id, version, definition)
       SELECT gen_random_uuid(), tenant_id, loan_product_id, 'v2', jsonb_set(definition, '{basePoints}', '600'::jsonb)
       FROM scorecards WHERE version = 'v1'`,
    );

    const detail = decidedCase(await recheck(mariaCase.id, bureauOf(mariaCase.version)));

    expect(detail.currentDecision.versions).toEqual({ product: 'Personal loan v1', ruleSet: 'v1', scorecard: 'v1', engine: 'engine-v1' });
    expect(detail.currentDecision.score).toBe(742);
    expect(detail.currentDecision.score).not.toBe(790);
  });
});

describe("decision-recheck: a re-check decides again from the stored inputs", () => {
  it("Inputs and decision date are carried over: re-checked a day later, the inputs and decision date equal the earlier record's, and the record has its own time", async () => {
    const mariaCase = await mariaBureauOutage();
    const submittedDay = manilaToday();
    testApp.clock.advanceSeconds(26 * 3600);
    await signInEveryone();
    expect(manilaToday()).not.toBe(submittedDay);

    const detail = decidedCase(await recheck(mariaCase.id, bureauOf(mariaCase.version)));

    expect(detail.currentDecision.inputs).toEqual(mariaCase.decision.inputs);
    expect(detail.currentDecision.inputs.decisionDate).toBe(submittedDay);
    expect(detail.currentDecision.inputs.decisionDate).not.toBe(manilaToday());
    expect(detail.currentDecision.inputs).toMatchObject({ amount: '150000.00', tenorMonths: 24, declaredMonthlyIncome: '85000.00', verifiedMonthlyIncome: '85000.00' });
    expect(detail.currentDecision.recordedAt).not.toBe(mariaCase.decision.recordedAt);
    expect(Date.parse(detail.currentDecision.recordedAt)).toBeGreaterThan(Date.parse(mariaCase.decision.recordedAt));
  });
});

// ===========================================================================
// When both services were unavailable, each is re-checked on its own
// ===========================================================================

describe('decision-recheck: when both services were unavailable, each is re-checked on its own', () => {
  it('Both down, then each comes back: the bureau re-check keeps the case referred on REF_KYC_AML_UNAVAILABLE, approval is refused, and the KYC/AML re-check approves it on the bureau record', async () => {
    const mariaCase = await mariaBothDown();
    expect(codesOf(mariaCase.decision.reasons)).toEqual(['REF_BUREAU_UNAVAILABLE', 'REF_KYC_AML_UNAVAILABLE']);
    faults.setMode('kyc_aml', 'outage');

    const afterBureau = decidedCase(await recheck(mariaCase.id, bureauOf(mariaCase.version)));

    expect(afterBureau.currentDecision).toMatchObject({ score: 742, grade: 'A', outcome: 'REFERRED' });
    expect(codesOf(afterBureau.currentDecision.reasons)).toEqual(['REF_KYC_AML_UNAVAILABLE']);
    expect(afterBureau.currentDecision.services.find((service) => service.service === 'kyc_aml')).toMatchObject({ availability: 'unavailable', cause: 'outage' });
    const refused = await recommend(mariaCase.id, { version: afterBureau.version, decision: 'approve' });
    const problem = expectProblem(refused, 409, 'NOT_APPROVABLE');
    expect(problem.detail).toMatch(/sanctions screening did not run/i);
    expect(problem.detail).toBe(NOT_APPROVABLE_TEXT[NotApprovableReason.ScreeningNotRun]);

    faults.setMode('kyc_aml', 'normal');
    const afterKyc = decidedCase(await recheck(mariaCase.id, kycOf(afterBureau.version)));

    expect(afterKyc.currentDecision).toMatchObject({ kind: 'recheck', recheckedService: 'kyc_aml', outcome: 'AUTO_APPROVED' });
    expect(afterKyc.currentDecision.supersedesId).toBe(afterBureau.currentDecision.id);
    expect(afterKyc.decisionRecords).toHaveLength(3);
  });

  it('with both down, re-checking the bureau does not call KYC/AML, and its stored failure stays', async () => {
    const mariaCase = await mariaBothDown();
    faults.setMode('kyc_aml', 'outage');
    const ports = spyOnPorts();

    try {
      const detail = decidedCase(await recheck(mariaCase.id, bureauOf(mariaCase.version)));

      expect(ports.kyc).not.toHaveBeenCalled();
      const earlier = mariaCase.decision.services.find((service) => service.service === 'kyc_aml');
      expect(detail.currentDecision.services.find((service) => service.service === 'kyc_aml')).toEqual(earlier);
    } finally {
      ports.restore();
    }
  });
});

// ===========================================================================
// The newest decision record is the case's current decision
// ===========================================================================

describe("decision-recheck: the newest decision record is the case's current decision", () => {
  it('Re-checked case is recommended, approved and offered: RECOMMENDED with the recommended terms matching the automated recommendation, APPROVED at grade A under Rina Aquino\'s authority, and an offer at grade A\'s monthly rate', async () => {
    const mariaCase = await mariaBureauOutage();
    const rechecked = await recheckedOk(mariaCase.id, bureauOf(mariaCase.version));

    const recommended = await recommend(mariaCase.id, { version: rechecked.version, decision: 'approve' });

    expect(recommended.status).toBe(200);
    const recommendedCase = decidedCase(recommended);
    expect(recommendedCase.status).toBe('RECOMMENDED');
    expect(recommendedCase.recommendations[0]).toMatchObject({ decision: 'approve', amount: '150000.00', tenorMonths: 24, matchesAutomated: true });

    const approved = await testApp
      .http()
      .post(v1(`/applications/${mariaCase.id}/approval-decision`))
      .set(bearer(tokens.rina))
      .set('Idempotency-Key', randomUUID())
      .send({ version: recommendedCase.version, decision: 'approve' });

    expect(approved.status).toBe(200);
    const approvedCase = decidedCase(approved);
    expect(approvedCase.status).toBe('APPROVED');
    expect(approvedCase.approverDecisions[0]).toMatchObject({
      decision: 'approve',
      amount: '150000.00',
      tenorMonths: 24,
      grade: 'A',
      authority: { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] },
    });

    const offer = await testApp.http().post(v1(`/applications/${mariaCase.id}/offer`)).set(bearer(tokens.paolo));

    expect(offer.status).toBe(201);
    const priced = await readCase(testApp, tokens.paolo, mariaCase.id);
    expect(priced.offer).toMatchObject({ amount: '150000.00', tenorMonths: 24, grade: 'A', monthlyAddOnRatePercent: '1.2000' });
  });

  it('Re-checked case becomes approvable: Paolo Tan recommends approval and the case is RECOMMENDED (200); before the re-check the same request is 409 NOT_APPROVABLE', async () => {
    const mariaCase = await mariaBureauOutage();
    const before = await recommend(mariaCase.id, { version: mariaCase.version, decision: 'approve' });
    expectProblem(before, 409, 'NOT_APPROVABLE');
    const rechecked = await recheckedOk(mariaCase.id, bureauOf(mariaCase.version));

    const response = await recommend(mariaCase.id, { version: rechecked.version, decision: 'approve' });

    expect(response.status).toBe(200);
    expect(decidedCase(response).status).toBe('RECOMMENDED');
  });
});

// ===========================================================================
// A re-check that finds a decline leaves the case decline-only
// ===========================================================================

describe('decision-recheck: a re-check that finds a decline leaves the case decline-only', () => {
  async function ramonSanctioned(): Promise<ApplicationDetail> {
    const ramonCase = await referredWith(ramon, ['kyc_aml']);
    expect(codesOf(ramonCase.decision.reasons)).toEqual(['REF_KYC_AML_UNAVAILABLE']);
    return decidedCase(await recheck(ramonCase.id, kycOf(ramonCase.version)));
  }

  it('KYC/AML re-check finds a sanctions match: the case is still REFERRED and the newest record is AUTO_DECLINED with KO_SANCTIONS, no score and no grade', async () => {
    const detail = await ramonSanctioned();

    expect(detail.status).toBe('REFERRED');
    expect(detail.currentDecision).toMatchObject({ kind: 'recheck', outcome: 'AUTO_DECLINED', score: null, grade: null });
    expect(codesOf(detail.currentDecision.reasons)).toEqual(['KO_SANCTIONS']);
  });

  it.each([
    ['approve', (version: number) => ({ version, decision: 'approve' })],
    [
      'counter_offer',
      (version: number) => ({ version, decision: 'counter_offer', amount: '80000.00', tenorMonths: 12, reasonCode: 'RVW_AFFORDABILITY', note: 'A lower amount fits.' }),
    ],
  ])('KYC/AML re-check finds a sanctions match: a recommendation to %s is 409 NOT_APPROVABLE with the decline-only wording and stores nothing', async (_decision, body) => {
    const detail = await ramonSanctioned();
    const before = await stored(detail.id);

    const response = await recommend(detail.id, body(detail.version));

    const problem = expectProblem(response, 409, 'NOT_APPROVABLE');
    expect(problem.detail).toBe(DECLINE_ONLY_DETAIL);
    await expectUnchanged(detail.id, before);
  });

  it('KYC/AML re-check finds a sanctions match: a recommendation to decline with a reason code and note is accepted', async () => {
    const detail = await ramonSanctioned();

    const response = await recommend(detail.id, { version: detail.version, decision: 'decline', reasonCode: 'RVW_POLICY', note: 'Possible sanctions match found on the re-check.' });

    expect(response.status).toBe(200);
    expect(decidedCase(response).status).toBe('RECOMMENDED');
    expect(decidedCase(response).recommendations[0]).toMatchObject({ decision: 'decline', reasonCode: 'RVW_POLICY' });
  });
});

// ===========================================================================
// A re-check while the service is still down changes nothing
// ===========================================================================

describe('decision-recheck: a re-check while the service is still down changes nothing', () => {
  it('Bureau still in outage: 503 DEPENDENCY_UNAVAILABLE naming the simulated bureau and the cause, and the case is REFERRED at version 3 with one record', async () => {
    const mariaCase = await mariaBureauOutage();
    expect(mariaCase.version).toBe(3);
    faults.setMode('credit_bureau', 'outage');
    const before = await stored(mariaCase.id);

    const response = await recheck(mariaCase.id, bureauOf(3));

    const problem = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(problem.detail).toBe('Credit bureau (simulated) is still unavailable (outage). Nothing was changed. Try again when it is back.');
    await expectUnchanged(mariaCase.id, before);
    expect(before).toMatchObject({ status: 'REFERRED', version: 3, records: 1, rechecks: 0 });
  });

  it('KYC/AML still in outage: 503 DEPENDENCY_UNAVAILABLE naming KYC/AML and nothing is stored', async () => {
    const mariaCase = await referredWith(maria, ['kyc_aml']);
    faults.setMode('kyc_aml', 'outage');
    const before = await stored(mariaCase.id);

    const response = await recheck(mariaCase.id, kycOf(mariaCase.version));

    const problem = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(problem.detail).toBe('KYC/AML (simulated) is still unavailable (outage). Nothing was changed. Try again when it is back.');
    await expectUnchanged(mariaCase.id, before);
  });

  it('Bureau still timing out: the answer arrives after the service timeout, well under 5 seconds, with 503 naming the cause "timeout", and nothing is stored', async () => {
    const mariaCase = await mariaBureauOutage();
    faults.setMode('credit_bureau', 'timeout');
    const before = await stored(mariaCase.id);

    const started = Date.now();
    const response = await recheck(mariaCase.id, bureauOf(mariaCase.version));
    const elapsedMs = Date.now() - started;

    const problem = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(problem.detail).toBe('Credit bureau (simulated) is still unavailable (timeout). Nothing was changed. Try again when it is back.');
    expect(elapsedMs).toBeGreaterThanOrEqual(SERVICE_TIMEOUT_MS - 20);
    expect(elapsedMs).toBeLessThan(5000);
    await expectUnchanged(mariaCase.id, before);
  });

  it('Same key works once the service is back: the key refused with 503 gives 200 when the bureau is back, and one re-check record is stored', async () => {
    const mariaCase = await mariaBureauOutage();
    const key = randomUUID();
    faults.setMode('credit_bureau', 'outage');
    const refused = await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });
    expectProblem(refused, 503, 'DEPENDENCY_UNAVAILABLE');

    faults.setMode('credit_bureau', 'normal');
    const response = await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });

    expect(response.status).toBe(200);
    expect(response.headers[REPLAYED]).toBeUndefined();
    expect(await stored(mariaCase.id)).toMatchObject({ records: 2, rechecks: 1, version: 4 });
  });
});

// ===========================================================================
// Only a loan officer re-checks, only an outage referral, from the current version
// ===========================================================================

describe('decision-recheck: only a loan officer re-checks, only an outage referral, from the current version', () => {
  it.each([
    ['Rina Aquino (approver)', 'rina'],
    ['Marco Bautista (loan operations)', 'marco'],
    ['Ella Reyes (loan operations supervisor)', 'ella'],
    ['Leo Santiago (tenant administrator)', 'leo'],
  ] as const)('Other roles cannot re-check: %s gets 403 ROLE_NOT_ALLOWED, no service is called and the case has one decision record', async (_who, who) => {
    const mariaCase = await mariaBureauOutage();
    const before = await stored(mariaCase.id);
    const ports = spyOnPorts();

    try {
      const response = await recheck(mariaCase.id, bureauOf(mariaCase.version), { token: tokens[who] });

      expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
      expect(ports.bureau).not.toHaveBeenCalled();
      expect(ports.kyc).not.toHaveBeenCalled();
      await expectUnchanged(mariaCase.id, before);
      expect(before.records).toBe(1);
    } finally {
      ports.restore();
    }
  });

  it('a re-check without a session is 401 and stores nothing', async () => {
    const mariaCase = await mariaBureauOutage();
    const before = await stored(mariaCase.id);

    const response = await testApp.http().post(v1(`/applications/${mariaCase.id}/recheck`)).set('Idempotency-Key', randomUUID()).send(bureauOf(mariaCase.version));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    await expectUnchanged(mariaCase.id, before);
  });

  it('a re-check of an unknown case is 404', async () => {
    const response = await recheck('00000000-0000-4000-8000-000000000999', bureauOf(1));

    expect(response.status).toBe(404);
  });

  it('Case not referred: an AUTO_APPROVED case is 409 RECHECK_NOT_AVAILABLE with the wording, no service is called and nothing is stored', async () => {
    const mariaCase = await submit(testApp, tokens.paolo, maria);
    expect(mariaCase.status).toBe('AUTO_APPROVED');
    const before = await stored(mariaCase.id);
    const ports = spyOnPorts();

    try {
      const response = await recheck(mariaCase.id, bureauOf(mariaCase.version));

      expect(expectProblem(response, 409, 'RECHECK_NOT_AVAILABLE').detail).toBe(NOT_AVAILABLE_DETAIL);
      expect(ports.bureau).not.toHaveBeenCalled();
      await expectUnchanged(mariaCase.id, before);
    } finally {
      ports.restore();
    }
  });

  it('Referred, but the service answered: Joel Reyes referred with both services answering is 409 RECHECK_NOT_AVAILABLE for either service and nothing is stored', async () => {
    const joelCase = await submit(testApp, tokens.paolo, joel);
    expect(codesOf(joelCase.decision.reasons)).toEqual(['REF_SCORE_BAND', 'REF_THIN_FILE']);
    const before = await stored(joelCase.id);
    const ports = spyOnPorts();

    try {
      for (const body of [bureauOf(joelCase.version), kycOf(joelCase.version)]) {
        expectProblem(await recheck(joelCase.id, body), 409, 'RECHECK_NOT_AVAILABLE');
      }

      expect(ports.bureau).not.toHaveBeenCalled();
      expect(ports.kyc).not.toHaveBeenCalled();
      await expectUnchanged(joelCase.id, before);
    } finally {
      ports.restore();
    }
  });

  it('a referral on a bureau outage cannot be re-checked for KYC/AML, which answered: 409 RECHECK_NOT_AVAILABLE and nothing is stored', async () => {
    const mariaCase = await mariaBureauOutage();
    const before = await stored(mariaCase.id);

    const response = await recheck(mariaCase.id, kycOf(mariaCase.version));

    expectProblem(response, 409, 'RECHECK_NOT_AVAILABLE');
    await expectUnchanged(mariaCase.id, before);
  });

  it('Already re-checked: a second bureau re-check with a new key is 409 RECHECK_NOT_AVAILABLE and the case has two decision records', async () => {
    const mariaCase = await mariaBureauOutage();
    const rechecked = await recheckedOk(mariaCase.id, bureauOf(mariaCase.version));

    const response = await recheck(mariaCase.id, bureauOf(rechecked.version));

    expectProblem(response, 409, 'RECHECK_NOT_AVAILABLE');
    expect(await stored(mariaCase.id)).toMatchObject({ records: 2, rechecks: 1, version: rechecked.version });
  });

  it('Case recommended for a decline: a re-check is 409 RECHECK_NOT_AVAILABLE and nothing is stored', async () => {
    const mariaCase = await mariaBureauOutage();
    const recommended = await recommend(mariaCase.id, {
      version: mariaCase.version,
      decision: 'decline',
      reasonCode: 'RVW_POLICY',
      note: 'The bureau is down and the applicant should apply again.',
    });
    expect(decidedCase(recommended).status).toBe('RECOMMENDED');
    const before = await stored(mariaCase.id);

    const response = await recheck(mariaCase.id, bureauOf(decidedCase(recommended).version));

    expectProblem(response, 409, 'RECHECK_NOT_AVAILABLE');
    await expectUnchanged(mariaCase.id, before);
  });

  it('Re-checking from a stale page: a case at version 4 re-checked from version 3 is 409 CONCURRENT_UPDATE telling him to reload, and nothing is stored', async () => {
    const mariaCase = await mariaBothDown();
    faults.setMode('kyc_aml', 'outage');
    const rechecked = await recheckedOk(mariaCase.id, bureauOf(mariaCase.version));
    expect(rechecked.version).toBe(4);
    faults.setMode('kyc_aml', 'normal');
    const before = await stored(mariaCase.id);
    const ports = spyOnPorts();

    try {
      const response = await recheck(mariaCase.id, kycOf(3));

      const problem = expectProblem(response, 409, 'CONCURRENT_UPDATE');
      expect(problem.detail).toMatch(/reload/i);
      expect(ports.kyc).not.toHaveBeenCalled();
      await expectUnchanged(mariaCase.id, before);
    } finally {
      ports.restore();
    }
  });

  it('a version ahead of the case (4 on a case at version 3) is also 409 CONCURRENT_UPDATE and nothing is stored', async () => {
    const mariaCase = await mariaBureauOutage();
    const before = await stored(mariaCase.id);

    const response = await recheck(mariaCase.id, bureauOf(mariaCase.version + 1));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    await expectUnchanged(mariaCase.id, before);
  });

  it.each([
    ['names the service "payroll"', (version: number) => ({ service: 'payroll', version }), 'service'],
    ['names no service', (version: number) => ({ version }), 'service'],
    ['has no version', () => ({ service: 'credit_bureau' }), 'version'],
    ['has a version of 0', () => ({ service: 'credit_bureau', version: 0 }), 'version'],
    ['has a version of -1', () => ({ service: 'credit_bureau', version: -1 }), 'version'],
    ['has a fractional version of 3.5', () => ({ service: 'credit_bureau', version: 3.5 }), 'version'],
    ['carries an extra field "score"', (version: number) => ({ service: 'credit_bureau', version, score: 800 }), 'score'],
  ] as const)('Invalid re-check request: a request that %s is 422 VALIDATION_FAILED naming "%s" and nothing is stored', async (_label, body, field) => {
    const mariaCase = await mariaBureauOutage();
    const before = await stored(mariaCase.id);
    const ports = spyOnPorts();

    try {
      const response = await recheck(mariaCase.id, body(mariaCase.version));

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), field);
      expect(ports.bureau).not.toHaveBeenCalled();
      await expectUnchanged(mariaCase.id, before);
    } finally {
      ports.restore();
    }
  });
});

// ===========================================================================
// Re-checking is idempotent and one at a time
// ===========================================================================

describe('decision-recheck: re-checking is idempotent and one at a time', () => {
  it('Same re-check sent twice: the repeat is 200 with Idempotent-Replayed true, returns the original case, and the case has exactly one re-check record', async () => {
    const mariaCase = await mariaBureauOutage();
    const key = randomUUID();
    const first = await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });
    expect(first.status).toBe(200);
    expect(first.headers[REPLAYED]).toBeUndefined();

    const second = await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });

    expect(second.status).toBe(200);
    expect(second.headers[REPLAYED]).toBe('true');
    expect(decidedCase(second).version).toBe(4);
    expect(decidedCase(second).currentDecision.id).toBe(decidedCase(first).currentDecision.id);
    expect(await stored(mariaCase.id)).toMatchObject({ records: 2, rechecks: 1, version: 4 });
  });

  it('a replay calls no service, even when the bureau is in outage again', async () => {
    const mariaCase = await mariaBureauOutage();
    const key = randomUUID();
    await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });
    faults.setMode('credit_bureau', 'outage');
    const ports = spyOnPorts();

    try {
      const replayed = await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });

      expect(replayed.status).toBe(200);
      expect(replayed.headers[REPLAYED]).toBe('true');
      expect(ports.bureau).not.toHaveBeenCalled();
    } finally {
      ports.restore();
    }
  });

  it('Same key, different service: a KYC/AML re-check with the key of a bureau re-check is 409 IDEMPOTENCY_KEY_REUSED and nothing changes', async () => {
    const mariaCase = await mariaBothDown();
    const key = randomUUID();
    const first = await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });
    expect(first.status).toBe(200);
    const before = await stored(mariaCase.id);

    const response = await recheck(mariaCase.id, kycOf(decidedCase(first).version), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    await expectUnchanged(mariaCase.id, before);
  });

  it('the same key from another loan officer is 409 IDEMPOTENCY_KEY_REUSED and nothing changes', async () => {
    const mariaCase = await mariaBureauOutage();
    const key = randomUUID();
    await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });
    const before = await stored(mariaCase.id);
    const second = await rinaAsSecondOfficer();

    try {
      const response = await recheck(mariaCase.id, bureauOf(mariaCase.version), { key, token: second.token });

      expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
      await expectUnchanged(mariaCase.id, before);
    } finally {
      await second.restore();
    }
  });

  it('the same key on another case is 409 IDEMPOTENCY_KEY_REUSED and the other case is unchanged', async () => {
    const mariaCase = await mariaBureauOutage();
    const joelCase = await referredWith(joel, ['credit_bureau']);
    const key = randomUUID();
    await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });
    const before = await stored(joelCase.id);

    const response = await recheck(joelCase.id, bureauOf(joelCase.version), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    await expectUnchanged(joelCase.id, before);
  });

  it('Missing idempotency key: no header is 422 with a field error for "Idempotency-Key", no service is called and nothing is stored', async () => {
    const mariaCase = await mariaBureauOutage();
    const before = await stored(mariaCase.id);
    const ports = spyOnPorts();

    try {
      const response = await recheck(mariaCase.id, bureauOf(mariaCase.version), { key: null });

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
      expect(ports.bureau).not.toHaveBeenCalled();
      await expectUnchanged(mariaCase.id, before);
    } finally {
      ports.restore();
    }
  });

  it.each(['not-a-uuid', ''])('an Idempotency-Key of "%s" is not a UUID: 422 with a field error for "Idempotency-Key" and nothing is stored', async (key) => {
    const mariaCase = await mariaBureauOutage();
    const before = await stored(mariaCase.id);

    const response = await recheck(mariaCase.id, bureauOf(mariaCase.version), { key });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
    await expectUnchanged(mariaCase.id, before);
  });

  it('Two re-checks at the same time: exactly one re-check record is stored, the case is at version 4 and the other is 409 CONCURRENT_UPDATE', async () => {
    const mariaCase = await mariaBureauOutage();
    expect(mariaCase.version).toBe(3);

    const responses = await Promise.all([
      recheck(mariaCase.id, bureauOf(3)),
      recheck(mariaCase.id, bureauOf(3)),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const loser = responses.find((response) => response.status === 409)!;
    expectProblem(loser, 409, 'CONCURRENT_UPDATE');
    expect(await stored(mariaCase.id)).toMatchObject({ records: 2, rechecks: 1, version: 4, status: 'REFERRED' });
  });
});

// ===========================================================================
// The case data shows every decision record and its labels
// ===========================================================================

describe('decision-recheck: the case data shows every decision record and its labels', () => {
  it('Records listed after a re-check: two records newest first, the automated decision still REFERRED, the current decision the re-check, every service result marked simulated with its name', async () => {
    const mariaCase = await mariaBureauOutage();
    await recheckedOk(mariaCase.id, bureauOf(mariaCase.version));

    const detail = await readCase(testApp, tokens.paolo, mariaCase.id);

    expect(detail.decisionRecords).toHaveLength(2);
    expect(detail.decisionRecords[0]).toMatchObject({
      kind: 'recheck',
      sequence: 2,
      recheckedService: 'credit_bureau',
      requestedBy: { displayName: STAFF.paolo.name, roleLabel: 'Loan officer' },
    });
    expect(detail.decisionRecords[1]).toMatchObject({ kind: 'automated', sequence: 1, recheckedService: null, requestedBy: null, supersedesId: null });
    expect(detail.decisionRecords[0]?.supersedesId).toBe(detail.decisionRecords[1]?.id);
    expect(detail.decision).toMatchObject({ outcome: 'REFERRED', score: null, grade: null });
    expect(codesOf(detail.decision.reasons)).toEqual(['REF_BUREAU_UNAVAILABLE']);
    expect(detail.currentDecision).toMatchObject({ kind: 'recheck', score: 742, grade: 'A' });
    expect(detail.currentDecision.id).toBe(detail.decisionRecords[0]?.id);
    const serviceNames = { credit_bureau: 'Credit bureau', kyc_aml: 'KYC/AML screening' };
    for (const services of [detail.decision.services, detail.currentDecision.services, ...detail.decisionRecords.map((record) => record.services)]) {
      expect(services.map((service) => service.service).sort()).toEqual(['credit_bureau', 'kyc_aml']);
      for (const service of services) {
        expect(service.simulated).toBe(true);
        expect(service.serviceName).toBe(serviceNames[service.service]);
      }
    }
  });

  it('a case never re-checked: its automated decision and its current decision are the same record, one decision record is listed', async () => {
    const joelCase = await submit(testApp, tokens.paolo, joel);

    const detail = await readCase(testApp, tokens.paolo, joelCase.id);

    expect(detail.decisionRecords).toHaveLength(1);
    expect(detail.decisionRecords[0]).toMatchObject({ kind: 'automated', sequence: 1 });
    expect(detail.currentDecision.id).toBe(detail.decisionRecords[0]?.id);
    expect(detail.currentDecision).toMatchObject({ kind: 'automated', outcome: detail.decision.outcome, score: detail.decision.score, grade: detail.decision.grade });
    expect(detail.currentDecision.recordedAt).toBe(detail.decision.recordedAt);
  });

  it('the case list shows the current decision: after a re-check to grade A with no reasons the case still reads REFERRED with grade A and no first reason', async () => {
    const mariaCase = await mariaBureauOutage();
    await recheckedOk(mariaCase.id, bureauOf(mariaCase.version));

    const list = await testApp.http().get(v1('/applications')).set(bearer(tokens.paolo));

    expect(list.status).toBe(200);
    const row = (list.body as { id: string; status: string; grade: string | null; firstReason: string | null }[]).find((entry) => entry.id === mariaCase.id);
    expect(row).toMatchObject({ status: 'REFERRED', grade: 'A', firstReason: null });
  });
});

// ===========================================================================
// Replay of a re-checked decision
// ===========================================================================

describe('automated-decision: replay of a re-checked decision', () => {
  it('Replay of a re-checked decision: with the bureau in outage again, the replay matches the re-check record (AUTO_APPROVED, 742, grade A) and calls no service', async () => {
    const mariaCase = await mariaBureauOutage();
    await recheckedOk(mariaCase.id, bureauOf(mariaCase.version));
    faults.setMode('credit_bureau', 'outage');
    const ports = spyOnPorts();

    try {
      const result = await replay(testApp, tokens.paolo, mariaCase.id);

      expect(result.matches).toBe(true);
      expect(result.differences).toEqual([]);
      expect(result.replayed).toMatchObject({ outcome: 'AUTO_APPROVED', score: 742, grade: 'A', reasonCodes: [] });
      expect(result.stored).toMatchObject({ outcome: 'AUTO_APPROVED', score: 742, grade: 'A' });
      expect(ports.bureau).not.toHaveBeenCalled();
      expect(ports.kyc).not.toHaveBeenCalled();
    } finally {
      ports.restore();
    }
  });
});
