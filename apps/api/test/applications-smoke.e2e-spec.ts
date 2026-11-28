import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { ConsentType } from '@whitebank-lending-mvp/core';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/** Smoke check for task 6.3: the controller is wired and the F1 path works end to end. The full scenario suite is task 6.6. */
let testApp: TestApp;
let paolo: string;
let rina: string;

const MARIA = {
  applicantId: SEED_IDS.applicants.mariaSantos,
  amount: '150000.00',
  tenorMonths: 24,
  declaredMonthlyIncome: '85000.00',
  verifiedMonthlyIncome: '85000.00',
  consents: [ConsentType.CreditBureauCheck, ConsentType.DataProcessing, ConsentType.TermsAndConditions],
};

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  testApp.clock.advanceSeconds(61);
  paolo = (await signIn(testApp, STAFF.paolo.email, STAFF.paolo.console)).accessToken;
  testApp.clock.advanceSeconds(61);
  rina = (await signIn(testApp, STAFF.rina.email, STAFF.rina.console)).accessToken;
});

afterAll(async () => {
  await testApp.app.close();
});

describe('applications: smoke', () => {
  it('Paolo submits Maria F1: 201, AUTO_APPROVED, score 742; the same key again is 200 with the replay header', async () => {
    const key = randomUUID();

    const first = await testApp.http().post(v1('/applications')).set(bearer(paolo)).set('Idempotency-Key', key).send(MARIA);

    expect(first.status).toBe(201);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(first.body.status).toBe('AUTO_APPROVED');
    expect(first.body.decision.score).toBe(742);

    const again = await testApp.http().post(v1('/applications')).set(bearer(paolo)).set('Idempotency-Key', key).send(MARIA);

    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.id).toBe(first.body.id);
  });

  it('reads the case back through the list, the detail and the replay endpoints', async () => {
    const list = await testApp.http().get(v1('/applications')).set(bearer(paolo));
    expect(list.status).toBe(200);
    const id = (list.body as { id: string }[])[0]?.id as string;

    const detail = await testApp.http().get(v1(`/applications/${id}`)).set(bearer(paolo));
    expect(detail.status).toBe(200);
    expect(detail.body.decision.score).toBe(742);

    const replay = await testApp.http().get(v1(`/applications/${id}/decision-record/replay`)).set(bearer(paolo));
    expect(replay.status).toBe(200);
    expect(replay.body.matches).toBe(true);

    const options = await testApp.http().get(v1('/applications/form-options')).set(bearer(paolo));
    expect(options.status).toBe(200);
    expect(options.body.applicants.length).toBeGreaterThan(0);
  });

  it('a path id that is not a UUID is 422 VALIDATION_FAILED', async () => {
    const response = await testApp.http().get(v1('/applications/not-a-uuid')).set(bearer(paolo));

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.errors).toEqual([{ field: 'id', message: 'The id must be a UUID.' }]);
  });

  it('an approver cannot submit or open form options, and no session is 401', async () => {
    const submit = await testApp.http().post(v1('/applications')).set(bearer(rina)).set('Idempotency-Key', randomUUID()).send(MARIA);
    const options = await testApp.http().get(v1('/applications/form-options')).set(bearer(rina));
    const anonymous = await testApp.http().get(v1('/applications'));

    expectProblem(submit, 403, 'ROLE_NOT_ALLOWED');
    expectProblem(options, 403, 'ROLE_NOT_ALLOWED');
    expectProblem(anonymous, 401, 'AUTHENTICATION_REQUIRED');
  });
});
