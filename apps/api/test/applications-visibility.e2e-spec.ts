import { randomUUID } from 'node:crypto';
import type { ApplicationDetail, ApplicationSummary } from '@whitebank-lending-mvp/core';
import { v1 } from './support/api-paths';
import {
  bodyFor,
  PERSONAS,
  resetApplications,
  SEED_AND_SIGN_IN_TIMEOUT_MS,
  signInEveryone,
  submit,
  type StaffTokens,
} from './support/applications';
import { expectProblem, invalidFields } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, resetAndSeed, type TestApp } from './support/test-app';

/** Task 6.6, part A: the "Each role sees only the cases its role may see" scenarios, through the HTTP API only. */
const { maria, joel, ramon } = PERSONAS;

let testApp: TestApp;
let tokens: StaffTokens;
let mariaCase: ApplicationDetail;
let joelCase: ApplicationDetail;
let ramonCase: ApplicationDetail;

async function submitCase(input: typeof maria): Promise<ApplicationDetail> {
  testApp.clock.advanceSeconds(60);
  const response = await submit(testApp, tokens.paolo, bodyFor(input));
  expect(response.status).toBe(201);
  return response.body as ApplicationDetail;
}

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  await resetApplications(testApp);
  tokens = await signInEveryone(testApp);
  // Maria (AUTO_APPROVED), Joel (REFERRED) and Ramon (AUTO_DECLINED), oldest first.
  mariaCase = await submitCase(maria);
  joelCase = await submitCase(joel);
  ramonCase = await submitCase(ramon);
}, SEED_AND_SIGN_IN_TIMEOUT_MS);

afterAll(async () => {
  await testApp.app.close();
});

/** What a 403 must never carry: any of the case's own data. */
function expectNoCaseData(body: unknown, source: ApplicationDetail, applicantName: string): void {
  const text = JSON.stringify(body);
  expect(text).not.toContain(applicantName);
  expect(text).not.toContain(applicantName.split(' ')[0] as string);
  expect(text).not.toContain(source.reference);
  expect(text).not.toContain(source.applicant.customerReference);
  expect(text).not.toContain(source.amount);
  expect(text).not.toContain(source.status);
  for (const key of ['applicant', 'decision', 'history', 'consents', 'amount', 'reference', 'declaredMonthlyIncome']) {
    expect(body).not.toHaveProperty(key);
  }
}

describe('loan-applications: each role sees only the cases its role may see', () => {
  it("Loan officer's case list: all three cases, newest first, with reference, applicant, amount, tenor, status, grade and first reason", async () => {
    const response = await testApp.http().get(v1('/applications')).set(bearer(tokens.paolo));

    expect(response.status).toBe(200);
    const rows = response.body as ApplicationSummary[];
    expect(rows.map((row) => row.applicantName)).toEqual(['Ramon Cruz', 'Joel Reyes', 'Maria Santos']);
    const [ramonRow, joelRow, mariaRow] = rows as [ApplicationSummary, ApplicationSummary, ApplicationSummary];
    expect(mariaRow).toMatchObject({
      id: mariaCase.id,
      reference: mariaCase.reference,
      amount: '150000.00',
      tenorMonths: 24,
      status: 'AUTO_APPROVED',
      grade: 'A',
      firstReason: null,
    });
    expect(joelRow).toMatchObject({
      id: joelCase.id,
      reference: joelCase.reference,
      amount: '200000.00',
      tenorMonths: 24,
      status: 'REFERRED',
      grade: 'C',
      firstReason: 'Thin credit bureau file: 1 trade line.',
    });
    expect(ramonRow).toMatchObject({
      id: ramonCase.id,
      reference: ramonCase.reference,
      amount: '100000.00',
      tenorMonths: 12,
      status: 'AUTO_DECLINED',
      grade: null,
      firstReason: 'Possible match on the simulated sanctions list.',
    });
    for (const row of rows) {
      expect(row.reference).toMatch(/^APP-\d+$/);
      expect(row.customerReference).toMatch(/^SYN-\d+$/);
    }
  });

  it('the loan officer can open each of the three cases', async () => {
    for (const created of [mariaCase, joelCase, ramonCase]) {
      const response = await testApp.http().get(v1(`/applications/${created.id}`)).set(bearer(tokens.paolo));

      expect(response.status).toBe(200);
      expect((response.body as ApplicationDetail).reference).toBe(created.reference);
    }
  });

  it.each([
    ['Rina Aquino', 'rina'],
    ['Ben Castro', 'ben'],
  ] as const)("Approver's case list has nothing to act on yet: %s gets 200 and an empty list", async (_name, who) => {
    const response = await testApp.http().get(v1('/applications')).set(bearer(tokens[who]));

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it.each([
    ['Marco Bautista', 'marco'],
    ['Ella Reyes', 'ella'],
  ] as const)('%s, in loan operations, sees no case that has only been decided automatically', async (_name, who) => {
    const response = await testApp.http().get(v1('/applications')).set(bearer(tokens[who]));

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it.each([
    ['Joel Reyes (REFERRED)', () => joelCase, 'Joel Reyes'],
    ['Maria Santos (AUTO_APPROVED)', () => mariaCase, 'Maria Santos'],
    ['Ramon Cruz (AUTO_DECLINED)', () => ramonCase, 'Ramon Cruz'],
  ] as const)('Approver opens a case outside her view: %s is 403 ROLE_NOT_ALLOWED with none of the case data', async (_name, pick, applicantName) => {
    const source = pick();

    const response = await testApp.http().get(v1(`/applications/${source.id}`)).set(bearer(tokens.rina));

    const problem = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expectNoCaseData(problem, source, applicantName);
  });

  it.each([
    ['Ben Castro', 'ben'],
    ['Marco Bautista', 'marco'],
    ['Ella Reyes', 'ella'],
  ] as const)("%s opening Joel Reyes's referred case is 403 ROLE_NOT_ALLOWED with none of the case data", async (_name, who) => {
    const response = await testApp.http().get(v1(`/applications/${joelCase.id}`)).set(bearer(tokens[who]));

    const problem = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expectNoCaseData(problem, joelCase, 'Joel Reyes');
  });

  it('Unknown or malformed case id: a well-formed id that does not exist is 404 NOT_FOUND', async () => {
    const response = await testApp.http().get(v1(`/applications/${randomUUID()}`)).set(bearer(tokens.paolo));

    expectProblem(response, 404, 'NOT_FOUND');
  });

  it.each(['not-a-uuid', '1234', 'APP-1001', 'a1000000-0000-4000-8000-00000000030x'])(
    'Unknown or malformed case id: "%s" is 422 VALIDATION_FAILED, not 404 or 500',
    async (id) => {
      const response = await testApp.http().get(v1(`/applications/${encodeURIComponent(id)}`)).set(bearer(tokens.paolo));

      const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
      expect(invalidFields(problem)).toContain('id');
    },
  );

  it('Tenant administrator cannot list cases: Leo Santiago with an admin session gets 403 ROLE_NOT_ALLOWED and no cases', async () => {
    const response = await testApp.http().get(v1('/applications')).set(bearer(tokens.leo));

    const problem = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expect(Array.isArray(problem)).toBe(false);
    expect(JSON.stringify(problem)).not.toContain('APP-');
  });

  it('the tenant administrator cannot open a case either', async () => {
    const response = await testApp.http().get(v1(`/applications/${joelCase.id}`)).set(bearer(tokens.leo));

    const problem = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expectNoCaseData(problem, joelCase, 'Joel Reyes');
  });

  it('the case list and a case page without a session are 401', async () => {
    const list = await testApp.http().get(v1('/applications'));
    const detail = await testApp.http().get(v1(`/applications/${joelCase.id}`));

    expectProblem(list, 401, 'AUTHENTICATION_REQUIRED');
    expectProblem(detail, 401, 'AUTHENTICATION_REQUIRED');
  });
});
