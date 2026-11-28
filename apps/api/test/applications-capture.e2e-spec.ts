import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import type { ApplicationDetail, ApplicationFormOptions } from '@whitebank-lending-mvp/core';
import {
  ALL_CONSENTS,
  bodyFor,
  bodyWithout,
  countRows,
  PERSONAS,
  queryRows,
  resetApplications,
  SEED_AND_SIGN_IN_TIMEOUT_MS,
  signInEveryone,
  submit,
  type StaffTokens,
} from './support/applications';
import { v1 } from './support/api-paths';
import { expectProblem, invalidFields, type ProblemBody, UUID_PATTERN } from './support/problem';
import { bearer } from './support/tokens';
import { CapturingLogger, createTestApp, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/** Task 6.6, part A: loan-applications and application-lifecycle scenarios, through the HTTP API only. */
const { maria, joel, ramon, liza, nico, rafael } = PERSONAS;
const REFERENCE_PATTERN = /^APP-\d+$/;
const AMOUNT_RANGE_MESSAGE = 'Amount must be between ₱20,000.00 and ₱500,000.00.';

let logger: CapturingLogger;
let testApp: TestApp;
let tokens: StaffTokens;

beforeAll(async () => {
  logger = new CapturingLogger();
  testApp = await createTestApp({ logger });
  await resetAndSeed(testApp.app);
  tokens = await signInEveryone(testApp);
}, SEED_AND_SIGN_IN_TIMEOUT_MS);

beforeEach(async () => {
  await resetApplications(testApp);
  logger.lines.length = 0;
});

afterAll(async () => {
  await testApp.app.close();
});

async function expectNothingCreated(): Promise<void> {
  expect(await countRows(testApp, 'applications')).toBe(0);
  expect(await countRows(testApp, 'application_consents')).toBe(0);
  expect(await countRows(testApp, 'case_events')).toBe(0);
  expect(await countRows(testApp, 'decision_records')).toBe(0);
}

function expectFieldError(problem: ProblemBody, field: string, message?: string): void {
  expect(invalidFields(problem)).toContain(field);
  if (message !== undefined) {
    expect(problem.errors).toContainEqual({ field, message });
  }
}

async function submitOk(input: typeof maria, token = tokens.paolo, overrides: Record<string, unknown> = {}): Promise<ApplicationDetail> {
  const response = await submit(testApp, token, bodyFor(input, overrides));
  expect(response.status).toBe(201);
  return response.body as ApplicationDetail;
}

describe('loan-applications: a loan officer submits an application', () => {
  it("Maria Santos's application is submitted: 201, an APP- reference, AUTO_APPROVED and the amounts as sent", async () => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria));

    expect(response.status).toBe(201);
    const detail = response.body as ApplicationDetail;
    expect(detail.reference).toMatch(REFERENCE_PATTERN);
    expect(detail.status).toBe('AUTO_APPROVED');
    expect(detail.amount).toBe('150000.00');
    expect(detail.tenorMonths).toBe(24);
    expect(detail.declaredMonthlyIncome).toBe('85000.00');
    expect(detail.verifiedMonthlyIncome).toBe('85000.00');
    expect(detail.applicant.displayName).toBe('Maria Santos');
    expect(detail.id).toMatch(UUID_PATTERN);
    expect(await countRows(testApp, 'applications')).toBe(1);
    expect(response.headers.location).toBe(v1(`/applications/${detail.id}`));
  });

  it('a submitted case is returned by its own page with the same content as the submit response', async () => {
    const created = await submitOk(maria);

    const read = await testApp.http().get(v1(`/applications/${created.id}`)).set(bearer(tokens.paolo));

    expect(read.status).toBe(200);
    expect(read.body).toEqual(created);
  });

  it('Case survives a reload: a fresh app instance on the same database returns the same case', async () => {
    const created = await submitOk(maria);
    const before = await testApp.http().get(v1(`/applications/${created.id}`)).set(bearer(tokens.paolo));

    // The session key is random per process, so a restarted API needs a new sign-in (a session is not a case).
    const reloaded = await createTestApp({ logger });
    try {
      reloaded.clock.advanceSeconds(61);
      const paolo = (await signIn(reloaded, STAFF.paolo.email, STAFF.paolo.console)).accessToken;
      const after = await reloaded.http().get(v1(`/applications/${created.id}`)).set(bearer(paolo));
      const list = await reloaded.http().get(v1('/applications')).set(bearer(paolo));

      expect(after.status).toBe(200);
      expect(after.body).toEqual(before.body);
      expect(after.body).toEqual(created);
      expect((list.body as { id: string }[]).map((row) => row.id)).toEqual([created.id]);
    } finally {
      await reloaded.app.close();
    }
  });

  it.each([
    ['Maria Santos (auto-approved)', maria],
    ['Joel Reyes (referred)', joel],
    ['Ramon Cruz (auto-declined)', ramon],
  ])('The case pins the versions it was decided with: %s', async (_name, input) => {
    const created = await submitOk(input);

    expect(created.productLabel).toBe('Personal loan v1');
    expect(created.decision.versions.product).toMatch(/Personal loan v1/);
    expect(created.decision.versions.ruleSet).toMatch(/v1/);
    expect(created.decision.versions.scorecard).toMatch(/v1/);
    const [row] = await queryRows<{ loan_product_id: string; rule_set_id: string; scorecard_id: string }>(
      testApp,
      'SELECT loan_product_id, rule_set_id, scorecard_id FROM applications WHERE id = $1',
      [created.id],
    );
    expect(row).toEqual({
      loan_product_id: SEED_IDS.personalLoanV1,
      rule_set_id: SEED_IDS.ruleSetV1,
      scorecard_id: SEED_IDS.scorecardV1,
    });
  });

  it.each([
    ['Rina Aquino (approver)', 'rina'],
    ['Ben Castro (approver)', 'ben'],
    ['Marco Bautista (loan operations)', 'marco'],
    ['Ella Reyes (loan operations supervisor)', 'ella'],
    ['Leo Santiago (tenant administrator, admin console)', 'leo'],
  ] as const)('Only a loan officer can submit: %s gets 403 ROLE_NOT_ALLOWED and nothing is created', async (_name, who) => {
    const response = await submit(testApp, tokens[who], bodyFor(maria));

    const problem = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expect(JSON.stringify(problem)).not.toContain('Maria');
    await expectNothingCreated();
  });

  it('a submission without a session is 401 and creates nothing', async () => {
    const response = await testApp.http().post(v1('/applications')).set('Idempotency-Key', randomUUID()).send(bodyFor(maria));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    await expectNothingCreated();
  });
});

describe('loan-applications: amount and tenor must be within the product limits', () => {
  it('Amount below the minimum: 19999.99 is 422 with the exact message and nothing is created', async () => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { amount: '19999.99' }));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expectFieldError(problem, 'amount', AMOUNT_RANGE_MESSAGE);
    await expectNothingCreated();
  });

  it('Amount above the maximum: 500000.01 is 422 with a field error for amount and nothing is created', async () => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { amount: '500000.01' }));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expectFieldError(problem, 'amount', AMOUNT_RANGE_MESSAGE);
    await expectNothingCreated();
  });

  it('Amounts on the limits are accepted: 20000.00 and 500000.00 for two different applicants', async () => {
    const low = await submit(testApp, tokens.paolo, bodyFor(maria, { amount: '20000.00' }));
    const high = await submit(testApp, tokens.paolo, bodyFor(rafael));

    expect(low.status).toBe(201);
    expect((low.body as ApplicationDetail).amount).toBe('20000.00');
    expect(high.status).toBe(201);
    expect((high.body as ApplicationDetail).amount).toBe('500000.00');
    expect(await countRows(testApp, 'applications')).toBe(2);
  });

  it.each([5, 37])('Tenor outside 6 to 36 months: %i months is 422 with the exact message and nothing is created', async (tenorMonths) => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { tenorMonths }));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expectFieldError(problem, 'tenorMonths', 'Tenor must be 6 to 36 months.');
    await expectNothingCreated();
  });

  it.each([6, 36])('a tenor of %i months, on the limit, is accepted', async (tenorMonths) => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { tenorMonths }));

    expect(response.status).toBe(201);
    expect((response.body as ApplicationDetail).tenorMonths).toBe(tenorMonths);
  });

  it.each([0, -12, 24.5, '24', null])('a tenor of %p is 422 with a field error for tenorMonths', async (tenorMonths) => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { tenorMonths }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'tenorMonths');
    await expectNothingCreated();
  });

  it.each([
    ['the JSON number 150000', 150000],
    ['three decimals', '150000.005'],
    ['a comma', '150,000.00'],
    ['a negative amount', '-150000.00'],
    ['zero', '0.00'],
    ['an empty string', ''],
    ['text', 'abc'],
  ])('Amount sent as a number or with three decimals: %s is 422 with a field error for amount', async (_name, amount) => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { amount }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'amount');
    await expectNothingCreated();
  });
});

describe('loan-applications: incomplete or unexpected input is refused', () => {
  it('Missing declared income: 422 with "Enter declared monthly income." and nothing is created', async () => {
    const response = await submit(testApp, tokens.paolo, bodyWithout(maria, 'declaredMonthlyIncome'));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expectFieldError(problem, 'declaredMonthlyIncome', 'Enter declared monthly income.');
    await expectNothingCreated();
  });

  it.each(['applicantId', 'amount', 'tenorMonths', 'declaredMonthlyIncome', 'verifiedMonthlyIncome', 'consents'])(
    'a submission without %s is 422 with a field error for it',
    async (field) => {
      const response = await submit(testApp, tokens.paolo, bodyWithout(maria, field));

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), field);
      await expectNothingCreated();
    },
  );

  it('an empty body gets one field error per missing field and creates nothing', async () => {
    const response = await submit(testApp, tokens.paolo, {});

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(problem)).toEqual(
      expect.arrayContaining(['applicantId', 'amount', 'tenorMonths', 'declaredMonthlyIncome', 'verifiedMonthlyIncome', 'consents']),
    );
    await expectNothingCreated();
  });

  it('two problems in one submission are two field errors', async () => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { amount: '19999.99', tenorMonths: 5 }));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expectFieldError(problem, 'amount');
    expectFieldError(problem, 'tenorMonths');
    await expectNothingCreated();
  });

  it('Unknown applicant: a well-formed id that is not seeded is 422 with a field error for applicantId', async () => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { applicantId: randomUUID() }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'applicantId');
    await expectNothingCreated();
  });

  it('an applicant id that is not a UUID is 422 with a field error for applicantId', async () => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { applicantId: 'maria-santos' }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'applicantId');
    await expectNothingCreated();
  });

  it('Zero verified income: "0.00" is 422 with a field error for verifiedMonthlyIncome', async () => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { verifiedMonthlyIncome: '0.00' }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'verifiedMonthlyIncome');
    await expectNothingCreated();
  });

  it.each([
    ['a negative amount', '-1.00'],
    ['above 10,000,000.00', '10000000.01'],
    ['three decimals', '85000.001'],
    ['a JSON number', 85000],
  ])('declared income given as %s is 422 with a field error for declaredMonthlyIncome', async (_name, declaredMonthlyIncome) => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { declaredMonthlyIncome }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'declaredMonthlyIncome');
    await expectNothingCreated();
  });

  it('income of exactly 10,000,000.00 is accepted', async () => {
    const response = await submit(
      testApp,
      tokens.paolo,
      bodyFor(maria, { declaredMonthlyIncome: '10000000.00', verifiedMonthlyIncome: '10000000.00' }),
    );

    expect(response.status).toBe(201);
  });

  it.each([
    ['status', 'AUTO_APPROVED'],
    ['reference', 'APP-1'],
    ['version', 5],
    ['id', randomUUID()],
    ['idempotencyKey', randomUUID()],
  ])('Client tries to set the status: an extra field "%s" is 422 with a field error for it and nothing is created', async (field, value) => {
    const response = await submit(testApp, tokens.paolo, bodyFor(ramon, { [field]: value }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), field);
    await expectNothingCreated();
  });
});

describe('loan-applications: three consents are required and recorded', () => {
  it('One consent missing: data processing not given is 422 with the exact message and nothing is created', async () => {
    const consents = ALL_CONSENTS.filter((type) => type !== 'data_processing');

    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { consents }));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expectFieldError(problem, 'consents', 'All three consents are required before submitting.');
    await expectNothingCreated();
  });

  it.each([
    ['an empty list', []],
    ['only credit bureau check', ['credit_bureau_check']],
    ['the same consent three times', ['data_processing', 'data_processing', 'data_processing']],
    ['two different consents and a repeat', ['credit_bureau_check', 'credit_bureau_check', 'terms_and_conditions']],
    ['a consent that does not exist', ['credit_bureau_check', 'data_processing', 'marketing']],
    ['a string instead of a list', 'credit_bureau_check,data_processing,terms_and_conditions'],
  ])('consents given as %s is 422 with a field error for consents and nothing is created', async (_name, consents) => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { consents }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'consents');
    await expectNothingCreated();
  });

  it('Consents are recorded: three consents, each with text version, time, branch-assisted channel and Paolo Tan', async () => {
    const created = await submitOk(maria);

    expect(created.consents).toHaveLength(3);
    expect(created.consents.map((consent) => consent.type).sort()).toEqual([...ALL_CONSENTS].sort());
    for (const consent of created.consents) {
      expect(consent.textVersion.length).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(consent.givenAt))).toBe(false);
      expect(consent.channel).toBe('branch_assisted');
      expect(consent.recordedBy).toBe('Paolo Tan');
    }
    const stored = await queryRows<{ recorded_by: string; channel: string }>(
      testApp,
      'SELECT recorded_by, channel FROM application_consents WHERE application_id = $1',
      [created.id],
    );
    expect(stored).toHaveLength(3);
    expect(stored.every((row) => row.recorded_by === SEED_IDS.staff.paoloTan && row.channel === 'branch_assisted')).toBe(true);
  });
});

describe('loan-applications: submitting is idempotent', () => {
  it('Missing idempotency key: no header is 422 with a field error for Idempotency-Key and nothing is created', async () => {
    const response = await submit(testApp, tokens.paolo, bodyFor(maria), null);

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
    await expectNothingCreated();
  });

  it.each(['not-a-uuid', '12345', '0000', 'a1000000-0000-4000-8000-00000000030', 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz'])(
    'Missing idempotency key: the value "%s" is not a UUID, 422 and nothing is created',
    async (key) => {
      const response = await submit(testApp, tokens.paolo, bodyFor(maria), key);

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
      await expectNothingCreated();
    },
  );

  it('Same request sent twice: 200, the same case and decision, still one application, one decision record and three history entries', async () => {
    const key = randomUUID();
    const first = await submit(testApp, tokens.paolo, bodyFor(maria), key);
    const second = await submit(testApp, tokens.paolo, bodyFor(maria), key);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.headers.location).toBeUndefined();
    const created = first.body as ApplicationDetail;
    const replayed = second.body as ApplicationDetail;
    expect(replayed.id).toBe(created.id);
    expect(replayed.reference).toBe(created.reference);
    expect(replayed.decision).toEqual(created.decision);
    expect(replayed.history).toHaveLength(3);
    expect(await countRows(testApp, 'applications')).toBe(1);
    expect(await countRows(testApp, 'decision_records')).toBe(1);
    expect(await countRows(testApp, 'case_events')).toBe(3);
    expect(await countRows(testApp, 'application_consents')).toBe(3);
  });

  it('a repeat that arrives after the case was decided still returns the original, not a duplicate-open error', async () => {
    const key = randomUUID();
    await submit(testApp, tokens.paolo, bodyFor(joel), key);

    const again = await submit(testApp, tokens.paolo, bodyFor(joel), key);

    expect(again.status).toBe(200);
    expect(await countRows(testApp, 'applications')).toBe(1);
  });

  it('Same key, different request: 160000.00 after 150000.00 is 409 IDEMPOTENCY_KEY_REUSED and nothing changes', async () => {
    const key = randomUUID();
    const first = await submit(testApp, tokens.paolo, bodyFor(maria), key);
    const created = first.body as ApplicationDetail;

    const second = await submit(testApp, tokens.paolo, bodyFor(maria, { amount: '160000.00' }), key);

    expectProblem(second, 409, 'IDEMPOTENCY_KEY_REUSED');
    expect(await countRows(testApp, 'applications')).toBe(1);
    expect(await countRows(testApp, 'case_events')).toBe(3);
    const read = await testApp.http().get(v1(`/applications/${created.id}`)).set(bearer(tokens.paolo));
    expect(read.body).toEqual(created);
    expect((read.body as ApplicationDetail).amount).toBe('150000.00');
  });

  it('Same key, different request: the same key for another applicant is 409 IDEMPOTENCY_KEY_REUSED and no second case exists', async () => {
    const key = randomUUID();
    await submit(testApp, tokens.paolo, bodyFor(maria), key);

    const second = await submit(testApp, tokens.paolo, bodyFor(joel), key);

    expectProblem(second, 409, 'IDEMPOTENCY_KEY_REUSED');
    expect(await countRows(testApp, 'applications')).toBe(1);
  });

  it('a refused submission does not use up its key: the corrected request with the same key is accepted', async () => {
    const key = randomUUID();
    const refused = await submit(testApp, tokens.paolo, bodyFor(maria, { amount: '19999.99' }), key);
    expect(refused.status).toBe(422);

    const corrected = await submit(testApp, tokens.paolo, bodyFor(maria), key);

    expect(corrected.status).toBe(201);
    expect(await countRows(testApp, 'applications')).toBe(1);
  });

  it('Same key sent twice at the same time: 24 parallel pairs each name one case and none gets DUPLICATE_OPEN_APPLICATION', async () => {
    const people = [maria, joel, ramon, liza, nico, rafael];
    const rounds = 4;

    for (let round = 0; round < rounds; round += 1) {
      await resetApplications(testApp);
      const pairs = await Promise.all(
        people.map(async (input) => {
          const key = randomUUID();
          const body = bodyFor(input);
          const [a, b] = await Promise.all([submit(testApp, tokens.paolo, body, key), submit(testApp, tokens.paolo, body, key)]);
          return { input, a, b };
        }),
      );

      for (const { input, a, b } of pairs) {
        const label = `${input.name}, round ${round}`;
        expect([label, [a.status, b.status].sort()]).toEqual([label, [200, 201]]);
        expect((a.body as ApplicationDetail).id).toBe((b.body as ApplicationDetail).id);
        expect((a.body as ApplicationDetail).reference).toBe((b.body as ApplicationDetail).reference);
        expect((a.body as ProblemBody).code).not.toBe('DUPLICATE_OPEN_APPLICATION');
        expect((b.body as ProblemBody).code).not.toBe('DUPLICATE_OPEN_APPLICATION');
      }
      expect(await countRows(testApp, 'applications')).toBe(people.length);
      expect(await countRows(testApp, 'decision_records')).toBe(people.length);
      expect(await countRows(testApp, 'case_events')).toBe(people.length * 3);
      expect(await countRows(testApp, 'application_consents')).toBe(people.length * 3);
    }
  });
});

describe('loan-applications: an applicant cannot have two open applications for the same product', () => {
  it('Second application while one is open: 409 DUPLICATE_OPEN_APPLICATION naming Joel Reyes and the real reference, with openApplicationId', async () => {
    const open = await submitOk(joel);
    expect(open.status).toBe('REFERRED');

    const response = await submit(testApp, tokens.paolo, bodyFor(joel));

    const problem = expectProblem(response, 409, 'DUPLICATE_OPEN_APPLICATION');
    expect(problem.detail).toBe(`Joel Reyes already has an open Personal loan application (${open.reference}).`);
    expect(problem.openApplicationId).toBe(open.id);
    expect(await countRows(testApp, 'applications')).toBe(1);
    expect(await countRows(testApp, 'decision_records')).toBe(1);
    expect(await countRows(testApp, 'case_events')).toBe(3);
  });

  it('an auto-approved application is open too: a second one for Maria Santos is 409 DUPLICATE_OPEN_APPLICATION', async () => {
    const open = await submitOk(maria);

    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { amount: '50000.00' }));

    const problem = expectProblem(response, 409, 'DUPLICATE_OPEN_APPLICATION');
    expect(problem.detail).toBe(`Maria Santos already has an open Personal loan application (${open.reference}).`);
    expect(problem.openApplicationId).toBe(open.id);
  });

  it('a duplicate for one applicant does not block another applicant', async () => {
    await submitOk(joel);

    const response = await submit(testApp, tokens.paolo, bodyFor(maria));

    expect(response.status).toBe(201);
  });

  it('New application after an auto-decline: Ramon Cruz can apply again and is decided', async () => {
    const declined = await submitOk(ramon);
    expect(declined.status).toBe('AUTO_DECLINED');

    const again = await submit(testApp, tokens.paolo, bodyFor(ramon));

    expect(again.status).toBe(201);
    const detail = again.body as ApplicationDetail;
    expect(detail.status).toBe('AUTO_DECLINED');
    expect(detail.id).not.toBe(declined.id);
    expect(detail.reference).not.toBe(declined.reference);
    expect(await countRows(testApp, 'applications')).toBe(2);
    expect(await countRows(testApp, 'decision_records')).toBe(2);
  });

  it('Two applications for one applicant at the same time: exactly one is created and the other is 409 DUPLICATE_OPEN_APPLICATION (10 rounds)', async () => {
    for (let round = 0; round < 10; round += 1) {
      await resetApplications(testApp);

      const [a, b] = await Promise.all([
        submit(testApp, tokens.paolo, bodyFor(nico), randomUUID()),
        submit(testApp, tokens.paolo, bodyFor(nico), randomUUID()),
      ]);

      const label = `round ${round}`;
      expect([label, [a.status, b.status].sort()]).toEqual([label, [201, 409]]);
      const loser = a.status === 409 ? a : b;
      const winner = a.status === 409 ? b : a;
      const problem = expectProblem(loser, 409, 'DUPLICATE_OPEN_APPLICATION');
      expect(problem.openApplicationId).toBe((winner.body as ApplicationDetail).id);
      expect(problem.detail).toBe(`Nico Villareal already has an open Personal loan application (${(winner.body as ApplicationDetail).reference}).`);
      expect(await countRows(testApp, 'applications')).toBe(1);
      expect(await countRows(testApp, 'decision_records')).toBe(1);
      expect(await countRows(testApp, 'case_events')).toBe(3);
    }
  });
});

describe('loan-applications: personal data stays out of the logs', () => {
  it('a 409 duplicate writes no log line containing the applicant name', async () => {
    await submitOk(joel);
    logger.lines.length = 0;

    const response = await submit(testApp, tokens.paolo, bodyFor(joel));

    expectProblem(response, 409, 'DUPLICATE_OPEN_APPLICATION');
    expect(logger.lines.length).toBeGreaterThan(0);
    expect(logger.text()).toContain('409');
    expect(logger.text()).not.toContain('Joel Reyes');
    expect(logger.text()).not.toContain('Joel');
    expect(logger.text()).not.toContain('Reyes');
  });

  it('a 409 for a reused idempotency key writes no applicant name or amount into the log', async () => {
    const key = randomUUID();
    await submit(testApp, tokens.paolo, bodyFor(maria), key);
    logger.lines.length = 0;

    const response = await submit(testApp, tokens.paolo, bodyFor(maria, { amount: '160000.00' }), key);

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    expect(logger.lines.length).toBeGreaterThan(0);
    expect(logger.text()).not.toContain('Maria');
    expect(logger.text()).not.toContain('Santos');
    expect(logger.text()).not.toContain('160000');
  });

  it('a submission that succeeds logs neither the applicant name, the customer reference nor the incomes', async () => {
    const response = await submit(testApp, tokens.paolo, bodyFor(liza));

    expect(response.status).toBe(201);
    expect(logger.lines.length).toBeGreaterThan(0);
    const text = logger.text();
    expect(text).not.toContain('Liza');
    expect(text).not.toContain('Navarro');
    expect(text).not.toContain('SYN-');
    expect(text).not.toContain('60000');
    expect(text).not.toContain('50000');
  });
});

describe('loan-applications: the loan officer gets the form choices from the API', () => {
  it('Form choices for the loan officer: the six seeded applicants with SYN- references and personal loan v1 with its limits', async () => {
    const response = await testApp.http().get(v1('/applications/form-options')).set(bearer(tokens.paolo));

    expect(response.status).toBe(200);
    const options = response.body as ApplicationFormOptions;
    expect(options.applicants).toHaveLength(6);
    expect(options.applicants.every((applicant) => /^SYN-\d+$/.test(applicant.customerReference))).toBe(true);
    expect(options.applicants.map((applicant) => [applicant.id, applicant.displayName]).sort()).toEqual(
      [
        [SEED_IDS.applicants.mariaSantos, 'Maria Santos'],
        [SEED_IDS.applicants.joelReyes, 'Joel Reyes'],
        [SEED_IDS.applicants.ramonCruz, 'Ramon Cruz'],
        [SEED_IDS.applicants.lizaNavarro, 'Liza Navarro'],
        [SEED_IDS.applicants.nicoVillareal, 'Nico Villareal'],
        [SEED_IDS.applicants.rafaelGomez, 'Rafael Gomez'],
      ].sort(),
    );
    expect(new Set(options.applicants.map((applicant) => applicant.customerReference)).size).toBe(6);
    expect(options.product).toMatchObject({
      label: 'Personal loan v1',
      version: 1,
      minAmount: '20000.00',
      maxAmount: '500000.00',
      minTenorMonths: 6,
      maxTenorMonths: 36,
    });
  });

  it.each([
    ['Rina Aquino (approver)', 'rina'],
    ['Ben Castro (approver)', 'ben'],
    ['Marco Bautista (loan operations)', 'marco'],
    ['Ella Reyes (loan operations supervisor)', 'ella'],
    ['Leo Santiago (tenant administrator)', 'leo'],
  ] as const)('Approver cannot load the form choices: %s gets 403 ROLE_NOT_ALLOWED with no applicants', async (_name, who) => {
    const response = await testApp.http().get(v1('/applications/form-options')).set(bearer(tokens[who]));

    const problem = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expect(problem).not.toHaveProperty('applicants');
    expect(JSON.stringify(problem)).not.toContain('SYN-');
  });

  it('form choices without a session are 401', async () => {
    const response = await testApp.http().get(v1('/applications/form-options'));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
  });
});

describe('application-lifecycle: every status change appends a case history entry', () => {
  it('Created and decided application has three entries in order: oldest first, actors, roles, times and reasons', async () => {
    const created = await submitOk(maria);

    const read = await testApp.http().get(v1(`/applications/${created.id}`)).set(bearer(tokens.paolo));
    const oldestFirst = [...(read.body as ApplicationDetail).history].reverse();

    expect(oldestFirst).toHaveLength(3);
    expect(oldestFirst.map((entry) => [entry.fromStatus, entry.toStatus])).toEqual([
      [null, 'DRAFT'],
      ['DRAFT', 'SUBMITTED'],
      ['SUBMITTED', 'AUTO_APPROVED'],
    ]);
    expect(oldestFirst.map((entry) => entry.sequence)).toEqual([1, 2, 3]);
    expect(oldestFirst.slice(0, 2).map((entry) => [entry.actor.kind, entry.actor.displayName, entry.actor.roleLabel])).toEqual([
      ['staff', 'Paolo Tan', 'Loan officer'],
      ['staff', 'Paolo Tan', 'Loan officer'],
    ]);
    expect([oldestFirst[2]?.actor.kind, oldestFirst[2]?.actor.displayName, oldestFirst[2]?.actor.roleLabel]).toEqual([
      'system',
      'System (automated decision)',
      'System',
    ]);
    for (const entry of oldestFirst) {
      expect(Number.isNaN(Date.parse(entry.occurredAt))).toBe(false);
      expect(entry.reason.trim().length).toBeGreaterThan(0);
    }
    const times = oldestFirst.map((entry) => Date.parse(entry.occurredAt));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(oldestFirst[2]?.reason).toMatch(/^Automated decision: Auto-approved \(decision record /);
    expect(oldestFirst[2]?.reason).toMatch(/decision record/i);
  });

  it.each([
    ['Joel Reyes (referred)', joel, 'REFERRED'],
    ['Ramon Cruz (auto-declined)', ramon, 'AUTO_DECLINED'],
  ] as const)('history of %s also has three entries ending in the decided status', async (_name, input, outcome) => {
    const created = await submitOk(input);

    expect(created.history).toHaveLength(3);
    expect(created.history[0]?.toStatus).toBe(outcome);
    expect(created.history[0]?.actor.displayName).toBe('System (automated decision)');
    expect(created.status).toBe(outcome);
  });

  it('a refused submission leaves no history behind', async () => {
    await submit(testApp, tokens.paolo, bodyFor(maria, { amount: '19999.99' }));
    await submit(testApp, tokens.rina, bodyFor(maria));

    expect(await countRows(testApp, 'case_events')).toBe(0);
  });
});
