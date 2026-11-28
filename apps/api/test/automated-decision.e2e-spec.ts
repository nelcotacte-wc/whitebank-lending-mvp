import { CREDIT_BUREAU_PORT, KYC_AML_PORT, type CreditBureauPort, type KycAmlPort } from '@whitebank-lending-mvp/contracts';
import type { ApplicationDetail } from '@whitebank-lending-mvp/core';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, ownerConnection, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';
import { clearApplications, PERSONAS, readCase, replay, submit, submitRaw } from './support/decision-support';

/** Task 6.6, part B: the automated decision through the HTTP API, from the automated-decision scenarios. */
const SERVICE_TIMEOUT_MS = 200;

let testApp: TestApp;
let faults: SimulatedServiceFaults;
let paolo: string;
let rina: string;

beforeAll(async () => {
  testApp = await createTestApp({ env: { SIM_SERVICE_TIMEOUT_MS: String(SERVICE_TIMEOUT_MS) } });
  await resetAndSeed(testApp.app);
  faults = testApp.app.get(SimulatedServiceFaults);
  testApp.clock.advanceSeconds(61);
  paolo = (await signIn(testApp, STAFF.paolo.email, STAFF.paolo.console)).accessToken;
  testApp.clock.advanceSeconds(61);
  rina = (await signIn(testApp, STAFF.rina.email, STAFF.rina.console)).accessToken;
});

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

const codesOf = (detail: ApplicationDetail): string[] => detail.decision.reasons.map((reason) => reason.code);

describe('automated decision: the named scenarios', () => {
  it('F1: Maria Santos is auto-approved with score 742, grade A and no reason codes', async () => {
    const detail = await submit(testApp, paolo, PERSONAS.maria);

    expect(detail.status).toBe('AUTO_APPROVED');
    expect(detail.decision.outcome).toBe('AUTO_APPROVED');
    expect(detail.decision.score).toBe(742);
    expect(detail.decision.grade).toBe('A');
    expect(detail.decision.reasons).toEqual([]);
  });

  it('F2: Joel Reyes is referred with score 612, grade C, REF_THIN_FILE and REF_SCORE_BAND', async () => {
    const detail = await submit(testApp, paolo, PERSONAS.joel);

    expect(detail.status).toBe('REFERRED');
    expect(detail.decision.score).toBe(612);
    expect(detail.decision.grade).toBe('C');
    expect(codesOf(detail).sort()).toEqual(['REF_SCORE_BAND', 'REF_THIN_FILE']);
  });

  it.each([
    ['Maria Santos', 'maria', 'AUTO_APPROVED', 742, 'A', []],
    ['Joel Reyes', 'joel', 'REFERRED', 612, 'C', ['REF_SCORE_BAND', 'REF_THIN_FILE']],
    ['Ramon Cruz', 'ramon', 'AUTO_DECLINED', null, null, ['KO_SANCTIONS']],
    ['Liza Navarro', 'liza', 'REFERRED', 732, 'B', ['REF_INCOME_MISMATCH']],
    ['Nico Villareal', 'nico', 'REFERRED', 707, 'B', ['REF_DTI']],
    ['Rafael Gomez', 'rafael', 'REFERRED', 722, 'B', ['REF_ABOVE_AUTO_LIMIT']],
  ] as const)('outcome table: %s is %s with score %s, grade %s and reasons %j', async (_name, persona, outcome, score, grade, reasons) => {
    const detail = await submit(testApp, paolo, PERSONAS[persona]);

    expect(detail.status).toBe(outcome);
    expect(detail.decision.outcome).toBe(outcome);
    expect(detail.decision.score).toBe(score);
    expect(detail.decision.grade).toBe(grade);
    expect(codesOf(detail).sort()).toEqual([...reasons]);
  });

  it('a declined or referred decision has at least one reason code with text; an approved one has none', async () => {
    for (const persona of ['maria', 'joel', 'ramon', 'liza', 'nico', 'rafael'] as const) {
      await clearApplications(testApp);
      const detail = await submit(testApp, paolo, PERSONAS[persona]);
      if (detail.decision.outcome === 'AUTO_APPROVED') {
        expect(detail.decision.reasons).toEqual([]);
      } else {
        expect(detail.decision.reasons.length).toBeGreaterThan(0);
        for (const reason of detail.decision.reasons) {
          expect(reason.text.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('Ramon Cruz is declined without a score, with no breakdown, no recommended terms and the sanctions wording', async () => {
    const detail = await submit(testApp, paolo, PERSONAS.ramon);

    expect(detail.decision.score).toBeNull();
    expect(detail.decision.grade).toBeNull();
    expect(detail.decision.scoreBreakdown).toBeNull();
    expect(detail.decision.recommendedTerms).toBeNull();
    expect(detail.decision.reasons).toEqual([{ code: 'KO_SANCTIONS', text: 'Possible match on the simulated sanctions list.' }]);
  });
});

describe('automated decision: boundaries', () => {
  it('an income difference of exactly 15% is not a trigger: Liza at 57500.00 declared and 50000.00 verified is auto-approved', async () => {
    const detail = await submit(testApp, paolo, { ...PERSONAS.liza, declaredMonthlyIncome: '57500.00', verifiedMonthlyIncome: '50000.00' });

    expect(detail.status).toBe('AUTO_APPROVED');
    expect(codesOf(detail)).not.toContain('REF_INCOME_MISMATCH');
  });

  it('an income difference just above 15% is a trigger: Liza at 57500.01 declared is referred', async () => {
    const detail = await submit(testApp, paolo, { ...PERSONAS.liza, declaredMonthlyIncome: '57500.01', verifiedMonthlyIncome: '50000.00' });

    expect(detail.status).toBe('REFERRED');
    expect(codesOf(detail)).toContain('REF_INCOME_MISMATCH');
  });

  it('an income difference in the other direction counts too: declared 42500.00 against verified 50000.00 is exactly 15% and not a trigger', async () => {
    const detail = await submit(testApp, paolo, { ...PERSONAS.liza, declaredMonthlyIncome: '42500.00', verifiedMonthlyIncome: '50000.00' });

    expect(codesOf(detail)).not.toContain('REF_INCOME_MISMATCH');
  });

  it('an amount of exactly 300000.00 is on the auto-approval limit and is auto-approved', async () => {
    const detail = await submit(testApp, paolo, { ...PERSONAS.maria, amount: '300000.00' });

    expect(detail.status).toBe('AUTO_APPROVED');
    expect(codesOf(detail)).not.toContain('REF_ABOVE_AUTO_LIMIT');
  });

  it('an amount of 300000.01 is above the limit and is referred with REF_ABOVE_AUTO_LIMIT', async () => {
    const detail = await submit(testApp, paolo, { ...PERSONAS.maria, amount: '300000.01' });

    expect(detail.status).toBe('REFERRED');
    expect(codesOf(detail)).toContain('REF_ABOVE_AUTO_LIMIT');
    expect(detail.decision.reasons.find((reason) => reason.code === 'REF_ABOVE_AUTO_LIMIT')?.text).toContain('300,000.01');
  });

  it("Nico's debt-to-income reason reads 'Debt-to-income 43% is above 40%.'", async () => {
    const detail = await submit(testApp, paolo, PERSONAS.nico);

    expect(detail.decision.reasons.find((reason) => reason.code === 'REF_DTI')?.text).toBe('Debt-to-income 43% is above 40%.');
  });

  it("Joel's reasons read plainly", async () => {
    const detail = await submit(testApp, paolo, PERSONAS.joel);

    expect(detail.decision.reasons.map((reason) => reason.text).sort()).toEqual([
      'Score 612 is in the referral band (600–699).',
      'Thin credit bureau file: 1 trade line.',
    ]);
  });

  it("recommended terms: Joel gets 160000.00 over 24 months and Maria 150000.00 over 24 months; a decline gets none", async () => {
    const joel = await submit(testApp, paolo, PERSONAS.joel);
    await clearApplications(testApp);
    const maria = await submit(testApp, paolo, PERSONAS.maria);

    expect(joel.decision.recommendedTerms).toEqual({ amount: '160000.00', tenorMonths: 24, note: null });
    expect(maria.decision.recommendedTerms).toEqual({ amount: '150000.00', tenorMonths: 24, note: null });
  });
});

describe('automated decision: simulated service faults', () => {
  it('a bureau outage refers a clean applicant with REF_BUREAU_UNAVAILABLE, no score, no grade and the outage wording', async () => {
    faults.setMode('credit_bureau', 'outage');

    const detail = await submit(testApp, paolo, PERSONAS.maria);

    expect(detail.status).toBe('REFERRED');
    expect(detail.decision.score).toBeNull();
    expect(detail.decision.grade).toBeNull();
    expect(detail.decision.scoreBreakdown).toBeNull();
    expect(detail.decision.reasons).toEqual([
      { code: 'REF_BUREAU_UNAVAILABLE', text: 'Credit bureau unavailable (simulated outage): routed to manual review.' },
    ]);
  });

  it('a bureau timeout behaves like an outage, is recorded as a timeout, and answers after the service timeout but well under 10 seconds', async () => {
    faults.setMode('credit_bureau', 'timeout');

    const started = Date.now();
    const response = await submitRaw(testApp, paolo, PERSONAS.maria);
    const elapsedMs = Date.now() - started;

    expect(response.status).toBe(201);
    const detail = response.body as ApplicationDetail;
    expect(detail.status).toBe('REFERRED');
    expect(detail.decision.score).toBeNull();
    expect(codesOf(detail)).toEqual(['REF_BUREAU_UNAVAILABLE']);
    expect(detail.decision.reasons[0]?.text).toBe('Credit bureau unavailable (simulated timeout): routed to manual review.');
    const bureau = detail.decision.services.find((service) => service.service === 'credit_bureau');
    expect(bureau?.availability).toBe('unavailable');
    expect(bureau?.cause).toBe('timeout');
    expect(elapsedMs).toBeGreaterThanOrEqual(SERVICE_TIMEOUT_MS - 20);
    expect(elapsedMs).toBeLessThan(5000);
  });

  it('a bureau outage still declines a sanctions match: Ramon is auto-declined with KO_SANCTIONS and not scored', async () => {
    faults.setMode('credit_bureau', 'outage');

    const detail = await submit(testApp, paolo, PERSONAS.ramon);

    expect(detail.status).toBe('AUTO_DECLINED');
    expect(codesOf(detail)).toEqual(['KO_SANCTIONS']);
    expect(detail.decision.score).toBeNull();
    expect(detail.decision.grade).toBeNull();
  });

  it('a KYC/AML outage blocks approval: Maria is referred with REF_KYC_AML_UNAVAILABLE and still scored 742, grade A', async () => {
    faults.setMode('kyc_aml', 'outage');

    const detail = await submit(testApp, paolo, PERSONAS.maria);

    expect(detail.status).toBe('REFERRED');
    expect(codesOf(detail)).toEqual(['REF_KYC_AML_UNAVAILABLE']);
    expect(detail.decision.score).toBe(742);
    expect(detail.decision.grade).toBe('A');
  });

  it('Unverified identity blocks approval: Maria with an unverified identity is referred with REF_IDENTITY_NOT_VERIFIED, score 742, grade A', async () => {
    // Test-only override of the simulated KYC/AML result: every fixture is verified, so the screening answer is altered here.
    const kycAdapter = testApp.app.get<KycAmlPort>(KYC_AML_PORT);
    const original = kycAdapter.screen.bind(kycAdapter);
    const spy = jest
      .spyOn(kycAdapter, 'screen')
      .mockImplementation(async (request, options) => ({ ...(await original(request, options)), identityVerified: false }));

    try {
      const detail = await submit(testApp, paolo, PERSONAS.maria);

      expect(detail.status).toBe('REFERRED');
      expect(codesOf(detail)).toEqual(['REF_IDENTITY_NOT_VERIFIED']);
      expect(detail.decision.reasons[0]?.text).toBe('Identity not verified by the simulated KYC/AML screening.');
      expect(detail.decision.score).toBe(742);
      expect(detail.decision.grade).toBe('A');
      expect(detail.decision.rules.find((rule) => rule.id === 'identity_verified')?.result).toBe('warn');

      const replayed = await replay(testApp, paolo, detail.id);
      expect(replayed.matches).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it('both services in outage refer with both unavailable reasons and no score', async () => {
    faults.setMode('credit_bureau', 'outage');
    faults.setMode('kyc_aml', 'outage');

    const detail = await submit(testApp, paolo, PERSONAS.maria);

    expect(detail.status).toBe('REFERRED');
    expect(codesOf(detail).sort()).toEqual(['REF_BUREAU_UNAVAILABLE', 'REF_KYC_AML_UNAVAILABLE']);
    expect(detail.decision.score).toBeNull();
  });
});

describe('automated decision: decision record content', () => {
  it("Joel's record holds the submitted inputs, labelled service results, derived values, every rule, the breakdown, outcome, terms, versions and time", async () => {
    const created = await submit(testApp, paolo, PERSONAS.joel);
    const { decision } = await readCase(testApp, paolo, created.id);

    expect(decision.inputs).toMatchObject({ amount: '200000.00', tenorMonths: 24, declaredMonthlyIncome: '40000.00', verifiedMonthlyIncome: '40000.00' });

    expect(decision.services.map((service) => [service.service, service.simulated, service.serviceName])).toEqual([
      ['credit_bureau', true, 'Credit bureau'],
      ['kyc_aml', true, 'KYC/AML screening'],
    ]);
    expect(decision.services.every((service) => service.availability === 'available')).toBe(true);

    expect(Number(decision.derived.debtToIncome)).toBe(0.3);

    const ruleIds = decision.rules.map((rule) => rule.id).sort();
    expect(ruleIds).toEqual(
      ['above_auto_limit', 'age', 'bureau_unavailable', 'decline_band', 'dti', 'existing_default', 'income_mismatch', 'identity_verified', 'kyc_aml_unavailable', 'refer_band', 'sanctions', 'thin_file'].sort(),
    );
    const results = Object.fromEntries(decision.rules.map((rule) => [rule.id, rule.result]));
    expect(results).toMatchObject({ thin_file: 'warn', refer_band: 'warn', age: 'pass', sanctions: 'pass', dti: 'pass', above_auto_limit: 'pass', identity_verified: 'pass' });
    for (const rule of decision.rules) {
      expect(['pass', 'fail', 'warn', 'not_evaluated']).toContain(rule.result);
    }

    expect(decision.scoreBreakdown?.total).toBe(612);
    expect(decision.scoreBreakdown?.lines.reduce((sum, line) => sum + line.points, 0)).toBe(612);
    expect(decision.score).toBe(612);
    expect(decision.grade).toBe('C');
    expect(decision.outcome).toBe('REFERRED');
    expect(decision.recommendedTerms).toEqual({ amount: '160000.00', tenorMonths: 24, note: null });
    expect(decision.versions).toEqual({ product: 'Personal loan v1', ruleSet: 'v1', scorecard: 'v1', engine: 'engine-v1' });
    expect(Number.isNaN(Date.parse(decision.recordedAt))).toBe(false);
  });

  it("Maria's score breakdown reads base 552, history +70, full file +45, debt-to-income +45, employed +30, total 742", async () => {
    const detail = await submit(testApp, paolo, PERSONAS.maria);

    const lines = detail.decision.scoreBreakdown?.lines.map((line) => line.points);
    expect(lines?.[0]).toBe(552);
    expect([...(lines ?? [])].sort((a, b) => a - b)).toEqual([0, 30, 45, 45, 70, 552]);
    expect(detail.decision.scoreBreakdown?.total).toBe(742);
  });
});

describe('automated decision: replay', () => {
  it("replay matches the stored decision: Joel replays to REFERRED, 612, C, the same reasons and recommended terms", async () => {
    const created = await submit(testApp, paolo, PERSONAS.joel);

    const result = await replay(testApp, paolo, created.id);

    expect(result.matches).toBe(true);
    expect(result.differences).toEqual([]);
    expect(result.replayed).toEqual({
      outcome: 'REFERRED',
      score: 612,
      grade: 'C',
      reasonCodes: expect.arrayContaining(['REF_THIN_FILE', 'REF_SCORE_BAND']),
      recommendedAmount: '160000.00',
      recommendedTenorMonths: 24,
    });
    expect(result.replayed).toEqual(result.stored);
    expect(result.versions).toEqual({ product: 'Personal loan v1', ruleSet: 'v1', scorecard: 'v1', engine: 'engine-v1' });
  });

  it('replay of an outage decision still matches after the bureau works again, and calls no service', async () => {
    faults.setMode('credit_bureau', 'outage');
    const created = await submit(testApp, paolo, PERSONAS.maria);
    faults.setMode('credit_bureau', 'normal');
    const bureauCall = jest.spyOn(testApp.app.get<CreditBureauPort>(CREDIT_BUREAU_PORT), 'getReport');
    const kycCall = jest.spyOn(testApp.app.get<KycAmlPort>(KYC_AML_PORT), 'screen');

    try {
      const result = await replay(testApp, paolo, created.id);

      expect(result.matches).toBe(true);
      expect(result.replayed?.outcome).toBe('REFERRED');
      expect(result.replayed?.reasonCodes).toEqual(['REF_BUREAU_UNAVAILABLE']);
      expect(result.replayed?.score).toBeNull();
      expect(bureauCall).not.toHaveBeenCalled();
      expect(kycCall).not.toHaveBeenCalled();
    } finally {
      bureauCall.mockRestore();
      kycCall.mockRestore();
    }
  });

  it('replay is refused to a role that cannot see the case: Rina gets 403 ROLE_NOT_ALLOWED on a referred case', async () => {
    const created = await submit(testApp, paolo, PERSONAS.joel);

    const response = await testApp.http().get(v1(`/applications/${created.id}/decision-record/replay`)).set(bearer(rina));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
  });

  it('replay without a session is 401', async () => {
    const created = await submit(testApp, paolo, PERSONAS.joel);

    const response = await testApp.http().get(v1(`/applications/${created.id}/decision-record/replay`));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
  });

  it('replay of an unknown case id is 404', async () => {
    const response = await testApp.http().get(v1('/applications/00000000-0000-4000-8000-000000000999/decision-record/replay')).set(bearer(paolo));

    expect(response.status).toBe(404);
  });
});

describe('automated decision: a newer scorecard version', () => {
  afterEach(async () => {
    // The scorecards table refuses DELETE, so the owner resets the whole test database.
    await resetAndSeed(testApp.app);
  });

  it('replay uses the version the decision used (v1) and a new application is decided with the newer scorecard v2', async () => {
    const maria = await submit(testApp, paolo, PERSONAS.maria);
    expect(maria.decision.versions.scorecard).toBe('v1');

    const owner = await ownerConnection(testApp.app);
    await owner.query(
      `INSERT INTO scorecards (id, tenant_id, loan_product_id, version, definition)
       SELECT gen_random_uuid(), tenant_id, loan_product_id, 'v2', jsonb_set(definition, '{basePoints}', '600'::jsonb)
       FROM scorecards WHERE version = 'v1'`,
    );

    const replayed = await replay(testApp, paolo, maria.id);
    expect(replayed.matches).toBe(true);
    expect(replayed.versions.scorecard).toBe('v1');
    expect(replayed.replayed?.score).toBe(742);

    const joel = await submit(testApp, paolo, PERSONAS.joel);
    expect(joel.decision.versions.scorecard).toBe('v2');
    expect(joel.decision.score).toBe(660);
    expect(joel.decision.score).not.toBe(612);

    const joelReplay = await replay(testApp, paolo, joel.id);
    expect(joelReplay.matches).toBe(true);
    expect(joelReplay.versions.scorecard).toBe('v2');
  });
});
