import { randomUUID } from 'node:crypto';
import type { ApplicationDetail, CaseResponse } from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { v1 } from './support/api-paths';
import { clearApplications, PERSONAS, readCase, submit } from './support/decision-support';
import { expectProblem } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/**
 * Credit-approval design D7, narrowed by the security review: a return's 200 reads the REFERRED case once without
 * the approver's case-view filter, and a replay of the same key does so only while that return is still the case's
 * latest move. After the case moves on, the replay is refused like any other read of a case outside the view.
 */
const { joel } = PERSONAS;
const BEN_NOTE = 'Check whether 24 months works.';
const RINA_NOTE = 'Rina asks for a proof of address first.';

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

function recommend(id: string, version: number): Promise<Response> {
  return Promise.resolve(
    testApp
      .http()
      .post(v1(`/applications/${id}/recommendation`))
      .set(bearer(tokens.paolo))
      .set('Idempotency-Key', randomUUID())
      .send({ version, decision: 'counter_offer', amount: '120000.00', tenorMonths: 36, reasonCode: 'RVW_AFFORDABILITY', note: 'Lower instalment fits his pay.' }),
  );
}

function sendReturn(id: string, version: number, note: string, token: string, key: string): Promise<Response> {
  return Promise.resolve(
    testApp.http().post(v1(`/applications/${id}/approval-decision`)).set(bearer(token)).set('Idempotency-Key', key).send({ version, decision: 'return', note }),
  );
}

/** Joel Reyes, RECOMMENDED by Paolo Tan. */
async function joelRecommended(): Promise<ApplicationDetail> {
  const referred = await submit(testApp, tokens.paolo, joel);
  expect(referred.status).toBe('REFERRED');
  const response = await recommend(referred.id, referred.version);
  expect(response.status).toBe(200);
  return (response.body as CaseResponse).case;
}

describe('credit-approval: a replay of a return (design D7)', () => {
  it('Ben Castro returns with a key and replays it at once: 200 with the REFERRED case and the replay header', async () => {
    const recommended = await joelRecommended();
    const key = randomUUID();
    const first = await sendReturn(recommended.id, recommended.version, BEN_NOTE, tokens.ben, key);
    expect(first.status).toBe(200);

    const replay = await sendReturn(recommended.id, recommended.version, BEN_NOTE, tokens.ben, key);

    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect((replay.body as CaseResponse).case.status).toBe('REFERRED');
    expect((replay.body as CaseResponse).case.approverDecisions[0]).toMatchObject({ decision: 'return', note: BEN_NOTE });
  });

  it('once the case has moved on, the replay is 403 ROLE_NOT_ALLOWED and says nothing about the later return', async () => {
    const recommended = await joelRecommended();
    const key = randomUUID();
    const first = await sendReturn(recommended.id, recommended.version, BEN_NOTE, tokens.ben, key);
    expect(first.status).toBe(200);
    const returned = await readCase(testApp, tokens.paolo, recommended.id);
    const again = await recommend(recommended.id, returned.version);
    expect(again.status).toBe(200);
    const recommendedAgain = (again.body as CaseResponse).case;
    const second = await sendReturn(recommended.id, recommendedAgain.version, RINA_NOTE, tokens.rina, randomUUID());
    expect(second.status).toBe(200);

    const replay = await sendReturn(recommended.id, recommended.version, BEN_NOTE, tokens.ben, key);

    expectProblem(replay, 403, 'ROLE_NOT_ALLOWED');
    const text = JSON.stringify(replay.body);
    expect(text).not.toContain(RINA_NOTE);
    expect(text).not.toContain(STAFF.rina.name);
    expect(text).not.toContain('approverDecisions');
  });
});
