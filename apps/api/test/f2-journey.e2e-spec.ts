import { randomUUID } from 'node:crypto';
import type { ApplicationDetail, CaseResponse } from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { v1 } from './support/api-paths';
import { clearApplications, PERSONAS, readCase, submit } from './support/decision-support';
import { bearer } from './support/tokens';
import { createTestApp, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/**
 * Task 8.1: the F2 journey as far as APPROVED, through the HTTP API only. Joel Reyes is submitted and referred,
 * Paolo Tan counter-offers, Ben Castro returns the case, Paolo counter-offers again, and Rina Aquino approves.
 */
const { joel } = PERSONAS;
const COUNTER_NOTE = 'Lower instalment fits his take-home pay.';
const RETURN_NOTE = 'Check whether 24 months works.';
const SECOND_NOTE = 'A shorter term still fits his take-home pay.';

let testApp: TestApp;
const tokens = {} as Record<'paolo' | 'rina' | 'ben', string>;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  for (const key of ['paolo', 'rina', 'ben'] as const) {
    testApp.clock.advanceSeconds(61);
    tokens[key] = (await signIn(testApp, STAFF[key].email, STAFF[key].console)).accessToken;
  }
}, 120_000);

beforeEach(async () => {
  await clearApplications(testApp);
});

afterAll(async () => {
  await testApp.app.close();
});

function recommend(id: string, body: Record<string, unknown>): Promise<Response> {
  return Promise.resolve(
    testApp.http().post(v1(`/applications/${id}/recommendation`)).set(bearer(tokens.paolo)).set('Idempotency-Key', randomUUID()).send(body),
  );
}

function decide(id: string, body: Record<string, unknown>, token: string): Promise<Response> {
  return Promise.resolve(
    testApp.http().post(v1(`/applications/${id}/approval-decision`)).set(bearer(token)).set('Idempotency-Key', randomUUID()).send(body),
  );
}

const caseOf = (response: Response): ApplicationDetail => (response.body as CaseResponse).case;

describe('F2 journey: a referred case is recommended, returned, recommended again and approved', () => {
  it('Joel Reyes goes from REFERRED to APPROVED, and the case history records every move in order', async () => {
    // Joel Reyes is submitted by Paolo Tan and referred, with a recommended 160000.00 over 24 months.
    const referred = await submit(testApp, tokens.paolo, joel);
    expect(referred.status).toBe('REFERRED');
    expect(referred.decision.grade).toBe('C');
    expect(referred.decision.recommendedTerms).toEqual({ amount: '160000.00', tenorMonths: 24, note: null });

    // Paolo Tan counter-offers 120000.00 over 36 months.
    const firstOffer = await recommend(referred.id, {
      version: referred.version,
      decision: 'counter_offer',
      amount: '120000.00',
      tenorMonths: 36,
      reasonCode: 'RVW_AFFORDABILITY',
      note: COUNTER_NOTE,
    });
    expect(firstOffer.status).toBe(200);
    expect(caseOf(firstOffer).status).toBe('RECOMMENDED');

    // Ben Castro returns the case with a note.
    const returned = await decide(referred.id, { version: caseOf(firstOffer).version, decision: 'return', note: RETURN_NOTE }, tokens.ben);
    expect(returned.status).toBe(200);
    expect(caseOf(returned).status).toBe('REFERRED');

    // Paolo Tan counter-offers again, 120000.00 over 24 months.
    const secondOffer = await recommend(referred.id, {
      version: caseOf(returned).version,
      decision: 'counter_offer',
      amount: '120000.00',
      tenorMonths: 24,
      reasonCode: 'RVW_AFFORDABILITY',
      note: SECOND_NOTE,
    });
    expect(secondOffer.status).toBe(200);
    expect(caseOf(secondOffer).status).toBe('RECOMMENDED');
    expect(caseOf(secondOffer).recommendations?.map((rec) => [rec.sequence, rec.amount, rec.tenorMonths])).toEqual([
      [2, '120000.00', 24],
      [1, '120000.00', 36],
    ]);

    // Rina Aquino approves the newest recommendation.
    const approved = await decide(referred.id, { version: caseOf(secondOffer).version, decision: 'approve' }, tokens.rina);
    expect(approved.status).toBe(200);
    expect(caseOf(approved).status).toBe('APPROVED');
    const decisions = caseOf(approved).approverDecisions ?? [];
    expect(decisions.map((entry) => entry.decision)).toEqual(['approve', 'return']);
    expect(decisions[0]).toMatchObject({
      decision: 'approve',
      amount: '120000.00',
      tenorMonths: 24,
      grade: 'C',
      authority: { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] },
      approver: { displayName: STAFF.rina.name, roleLabel: 'Approver' },
    });

    // Read as the loan officer, the history holds every move, oldest first.
    const detail = await readCase(testApp, tokens.paolo, referred.id);
    expect(detail.status).toBe('APPROVED');
    const oldestFirst = [...detail.history].reverse();
    expect(oldestFirst.map((entry) => entry.sequence)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(oldestFirst.map((entry) => [entry.fromStatus, entry.toStatus, entry.actor.kind, entry.actor.displayName, entry.actor.roleLabel])).toEqual([
      [null, 'DRAFT', 'staff', STAFF.paolo.name, 'Loan officer'],
      ['DRAFT', 'SUBMITTED', 'staff', STAFF.paolo.name, 'Loan officer'],
      ['SUBMITTED', 'REFERRED', 'system', 'System (automated decision)', 'System'],
      ['REFERRED', 'RECOMMENDED', 'staff', STAFF.paolo.name, 'Loan officer'],
      ['RECOMMENDED', 'REFERRED', 'staff', STAFF.ben.name, 'Approver'],
      ['REFERRED', 'RECOMMENDED', 'staff', STAFF.paolo.name, 'Loan officer'],
      ['RECOMMENDED', 'APPROVED', 'staff', STAFF.rina.name, 'Approver'],
    ]);
    expect(oldestFirst[3]?.reason).toContain(COUNTER_NOTE);
    expect(oldestFirst[4]?.reason).toContain(RETURN_NOTE);
    expect(oldestFirst[5]?.reason).toContain(SECOND_NOTE);
    expect(oldestFirst[6]?.reason).toContain('120,000.00');
    expect(oldestFirst[6]?.reason).toContain('24 months');
    expect(oldestFirst[6]?.reason).toContain('1,000,000.00');
  });
});
