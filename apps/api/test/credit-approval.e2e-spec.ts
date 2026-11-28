import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import {
  type ApplicationDetail,
  type CaseResponse,
  NOT_APPROVABLE_TEXT,
  REVIEW_MESSAGES,
  REVIEW_REASON_TEXT,
} from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { v1 } from './support/api-paths';
import { clearApplications, PERSONAS, readCase, submit } from './support/decision-support';
import { expectProblem, invalidFields, type ProblemBody } from './support/problem';
import { bearer, setUserRole } from './support/tokens';
import { createTestApp, ownerConnection, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/** Task 5.4: the credit-approval Scenarios (and the role-access row for the approval decision), through the HTTP API only. */
const { joel, nico, rafael } = PERSONAS;
const NOTE = 'Lower instalment fits his take-home pay.';
const RETURN_NOTE = 'Check whether 24 months works.';
const RINA_AUTHORITY = { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] };

let testApp: TestApp;
const tokens = {} as Record<'paolo' | 'rina' | 'ben' | 'marco' | 'ella' | 'leo', string>;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  for (const [key, user] of Object.entries(STAFF)) {
    testApp.clock.advanceSeconds(61);
    tokens[key as keyof typeof tokens] = (await signIn(testApp, user.email, user.console)).accessToken;
  }
}, 120_000);

beforeEach(async () => {
  await clearApplications(testApp);
});

afterAll(async () => {
  await testApp.app.close();
});

// ---------------------------------------------------------------------------
// Calls and bodies
// ---------------------------------------------------------------------------

function recommend(id: string, body: Record<string, unknown>, token: string = tokens.paolo): Promise<Response> {
  return Promise.resolve(
    testApp.http().post(v1(`/applications/${id}/recommendation`)).set(bearer(token)).set('Idempotency-Key', randomUUID()).send(body),
  );
}

function decide(
  id: string,
  body: Record<string, unknown>,
  options: { token?: string; key?: string | null } = {},
): Promise<Response> {
  const token = options.token ?? tokens.rina;
  const key = options.key === undefined ? randomUUID() : options.key;
  const call = testApp.http().post(v1(`/applications/${id}/approval-decision`)).set(bearer(token));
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

const recommendDecline = (version: number): Record<string, unknown> => ({
  version,
  decision: 'decline',
  reasonCode: 'RVW_AFFORDABILITY',
  note: 'The debt burden is too heavy for the stated income.',
});

const approve = (version: number, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({ version, decision: 'approve', ...overrides });

const declineIt = (version: number, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  version,
  decision: 'decline',
  reasonCode: 'RVW_AFFORDABILITY',
  note: 'The debt burden is too heavy for the stated income.',
  ...overrides,
});

const returnIt = (version: number, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  version,
  decision: 'return',
  note: RETURN_NOTE,
  ...overrides,
});

// ---------------------------------------------------------------------------
// Case builders
// ---------------------------------------------------------------------------

async function recommended(
  applicant: Parameters<typeof submit>[2],
  body: (version: number) => Record<string, unknown>,
): Promise<ApplicationDetail> {
  const referred = await submit(testApp, tokens.paolo, applicant);
  expect(referred.status).toBe('REFERRED');
  const response = await recommend(referred.id, body(referred.version));
  if (response.status !== 200) {
    throw new Error(`Set-up recommendation failed with ${response.status}: ${JSON.stringify(response.body)}`);
  }
  const detail = (response.body as CaseResponse).case;
  expect(detail.status).toBe('RECOMMENDED');
  return detail;
}

/** Joel Reyes (grade C), RECOMMENDED by Paolo Tan with a counter-offer of 120000.00 over 36 months. */
const joelRecommended = (): Promise<ApplicationDetail> => recommended(joel, (version) => counterOffer(version));

/** Rafael Gomez (grade B), RECOMMENDED for approval of the recommended terms, 480000.00 over 36 months. */
const rafaelRecommended = (): Promise<ApplicationDetail> => recommended(rafael, (version) => ({ version, decision: 'approve' }));

/** Nico Villareal, RECOMMENDED with a recommendation to decline. */
const nicoRecommendedDecline = (): Promise<ApplicationDetail> => recommended(nico, recommendDecline);

// ---------------------------------------------------------------------------
// What is stored, read as the owner, so a refused call can be shown to have changed nothing
// ---------------------------------------------------------------------------

interface Stored {
  readonly status: string;
  readonly version: number;
  readonly history: number;
  readonly decisions: number;
}

async function stored(id: string): Promise<Stored> {
  const connection = await ownerConnection(testApp.app);
  const [app]: { status: string; version: number }[] = await connection.query('SELECT status, version FROM applications WHERE id = $1', [id]);
  const [events]: { n: number }[] = await connection.query('SELECT count(*)::int AS n FROM case_events WHERE application_id = $1', [id]);
  const [rows]: { n: number }[] = await connection.query('SELECT count(*)::int AS n FROM approval_decisions WHERE application_id = $1', [id]);
  return { status: app?.status ?? 'MISSING', version: Number(app?.version), history: events?.n ?? -1, decisions: rows?.n ?? -1 };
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

const decidedCase = (response: Response): ApplicationDetail => (response.body as CaseResponse).case;

/**
 * Sends a return and then reads the case as the loan officer, whatever the return answered, so a test that only
 * needs a returned case does not depend on the answer to the return itself. Fails when the case is not REFERRED.
 */
async function returnAndReload(id: string, version: number, token: string = tokens.ben): Promise<ApplicationDetail> {
  await decide(id, returnIt(version), { token });
  const detail = await readCase(testApp, tokens.paolo, id);
  expect(detail.status).toBe('REFERRED');
  return detail;
}

// ---------------------------------------------------------------------------
// Fixtures made through the owner login, each restored afterwards
// ---------------------------------------------------------------------------

interface Fixture {
  readonly token: string;
  readonly restore: () => Promise<void>;
}

/**
 * Makes a seeded user an approver for one test, with an authority row when one is given (none when `authority` is
 * null), and signs them in again, because a session minted for another role is refused. `restore` puts the role
 * back and removes the authority row.
 */
async function becomeApprover(
  who: 'marco' | 'ella' | 'paolo',
  authority: { maxAmount: string; grades: readonly string[] } | null,
): Promise<Fixture> {
  const user = STAFF[who];
  const id = { marco: SEED_IDS.staff.marcoBautista, ella: SEED_IDS.staff.ellaReyes, paolo: SEED_IDS.staff.paoloTan }[who];
  const connection = await ownerConnection(testApp.app);
  await setUserRole(testApp, id, 'approver');
  if (authority !== null) {
    await connection.query('INSERT INTO approval_authorities (tenant_id, staff_user_id, max_amount, grades) VALUES ($1, $2, $3, $4)', [
      SEED_IDS.tenant,
      id,
      authority.maxAmount,
      authority.grades,
    ]);
  }
  testApp.clock.advanceSeconds(61);
  const token = (await signIn(testApp, user.email, user.console)).accessToken;
  return {
    token,
    restore: async () => {
      // Decisions keep a foreign key to the authority row they used, so clear the cases first.
      await clearApplications(testApp);
      await connection.query('DELETE FROM approval_authorities WHERE staff_user_id = $1', [id]);
      await setUserRole(testApp, id, user.role);
    },
  };
}

/** Changes Rina Aquino's authority row for one test; `restore` puts the seeded values back. */
async function changeRinaAuthority(maxAmount: string): Promise<() => Promise<void>> {
  const connection = await ownerConnection(testApp.app);
  await connection.query('UPDATE approval_authorities SET max_amount = $1 WHERE staff_user_id = $2', [maxAmount, SEED_IDS.staff.rinaAquino]);
  return async () => {
    await connection.query('UPDATE approval_authorities SET max_amount = $1 WHERE staff_user_id = $2', [RINA_AUTHORITY.maxAmount, SEED_IDS.staff.rinaAquino]);
  };
}

// ===========================================================================
// An approver approves a recommended case
// ===========================================================================

describe('credit-approval: an approver approves a recommended case', () => {
  it("F2: Rina Aquino approving Joel Reyes's counter-offer is 200, the case is APPROVED, and the approval keeps the terms, grade, approver and authority applied", async () => {
    const joelCase = await joelRecommended();
    expect(joelCase.decision.grade).toBe('C');

    const response = await decide(joelCase.id, approve(joelCase.version));

    expect(response.status).toBe(200);
    const detail = decidedCase(response);
    expect(detail.status).toBe('APPROVED');
    expect(detail.version).toBeGreaterThan(joelCase.version);
    expect(detail.approverDecisions).toHaveLength(1);
    expect(detail.approverDecisions?.[0]).toMatchObject({
      recommendationId: joelCase.recommendations?.[0]?.id,
      decision: 'approve',
      amount: '120000.00',
      tenorMonths: 36,
      grade: 'C',
      authority: { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] },
      reasonCode: null,
      note: null,
      approver: { displayName: STAFF.rina.name, roleLabel: 'Approver' },
    });
  });

  it('F2: the newest history entry is "Recommended to Approved" by Rina Aquino, Approver, naming the terms and the authority', async () => {
    const joelCase = await joelRecommended();

    await decide(joelCase.id, approve(joelCase.version));

    const [newest] = (await readCase(testApp, tokens.rina, joelCase.id)).history;
    expect(newest).toMatchObject({
      fromStatus: 'RECOMMENDED',
      toStatus: 'APPROVED',
      actor: { kind: 'staff', displayName: STAFF.rina.name, roleLabel: 'Approver' },
    });
    expect(newest?.reason).toContain('120,000.00');
    expect(newest?.reason).toContain('36 months');
    expect(newest?.reason).toContain('grade C');
    expect(newest?.reason).toContain('1,000,000.00');
  });

  it('the stored approval names the signed-in approver and her own authority row, and keeps the amount to the centavo', async () => {
    const joelCase = await recommended(joel, (version) => counterOffer(version, { amount: '119999.99' }));

    await decide(joelCase.id, approve(joelCase.version));

    const rows = await (await ownerConnection(testApp.app)).query(
      `SELECT approver_id, decision, amount::text AS amount, tenor_months, grade, authority_id, authority_max_amount::text AS limit, authority_grades
       FROM approval_decisions WHERE application_id = $1`,
      [joelCase.id],
    );
    expect(rows).toEqual([
      {
        approver_id: SEED_IDS.staff.rinaAquino,
        decision: 'approve',
        amount: '119999.99',
        tenor_months: 36,
        grade: 'C',
        authority_id: SEED_IDS.approvalAuthorities.rinaAquino,
        limit: '1000000.00',
        authority_grades: ['A', 'B', 'C'],
      },
    ]);
  });

  it('an approval of the recommended terms approves exactly those terms: Rafael Gomez at 480000.00 over 36 months, grade B', async () => {
    const rafaelCase = await rafaelRecommended();

    const response = await decide(rafaelCase.id, approve(rafaelCase.version));

    expect(response.status).toBe(200);
    expect(decidedCase(response).approverDecisions?.[0]).toMatchObject({ amount: '480000.00', tenorMonths: 36, grade: 'B' });
  });

  it('an approval may carry a note and keeps it, trimmed', async () => {
    const joelCase = await joelRecommended();

    const response = await decide(joelCase.id, approve(joelCase.version, { note: '   Income checked.   ' }));

    expect(response.status).toBe(200);
    expect(decidedCase(response).approverDecisions?.[0]?.note).toBe('Income checked.');
  });

  it('an approval with a reason code is 422 with a field error for reasonCode, because a reason code belongs to a decline', async () => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, approve(joelCase.version, { reasonCode: 'RVW_POLICY' }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'reasonCode', REVIEW_MESSAGES.reasonCodeOnlyForDecline);
    await expectUnchanged(joelCase.id, before);
  });

  it('Approving a recommendation to decline is refused: Nico Villareal gets 409 NOT_APPROVABLE with the exact detail and nothing is stored', async () => {
    const nicoCase = await nicoRecommendedDecline();
    const before = await stored(nicoCase.id);

    const response = await decide(nicoCase.id, approve(nicoCase.version));

    const problem = expectProblem(response, 409, 'NOT_APPROVABLE');
    expect(problem.detail).toBe('The loan officer recommended a decline. Return the case to change the recommendation, or decline it.');
    expect(problem.detail).toBe(NOT_APPROVABLE_TEXT.recommended_decline);
    await expectUnchanged(nicoCase.id, before);
  });

  it('a recommendation to decline is still refused for an approver with the highest authority and no matter the note', async () => {
    const nicoCase = await nicoRecommendedDecline();

    const response = await decide(nicoCase.id, approve(nicoCase.version, { note: 'Approve it anyway.' }));

    expectProblem(response, 409, 'NOT_APPROVABLE');
  });

  it.each(['amount', 'tenorMonths', 'approverId', 'authorityId', 'grade', 'status', 'recommendationId'])(
    'Approval request that tries to change the terms: an extra field "%s" is 422 with a field error for it and nothing changes',
    async (field) => {
      const joelCase = await joelRecommended();
      const before = await stored(joelCase.id);

      const response = await decide(joelCase.id, approve(joelCase.version, { [field]: field === 'tenorMonths' ? 12 : '130000.00' }));

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), field);
      await expectUnchanged(joelCase.id, before);
    },
  );

  it('an amount sent with an approval is refused even when it equals the recommended amount', async () => {
    const joelCase = await joelRecommended();

    const response = await decide(joelCase.id, approve(joelCase.version, { amount: '120000.00' }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'amount');
  });

  it.each([
    ['no decision', (version: number) => ({ version }), 'decision'],
    ['an unknown decision', (version: number) => ({ version, decision: 'maybe' }), 'decision'],
    ['a counter-offer decision, which only a loan officer makes', (version: number) => ({ version, decision: 'counter_offer' }), 'decision'],
    ['no version', () => ({ decision: 'approve' }), 'version'],
    ['a version of zero', () => ({ version: 0, decision: 'approve' }), 'version'],
    ['a fractional version', () => ({ version: 1.5, decision: 'approve' }), 'version'],
    ['a version sent as text', () => ({ version: '1', decision: 'approve' }), 'version'],
  ] as const)('a body with %s is 422 with a field error for %s and nothing is stored', async (_label, body, field) => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, body(joelCase.version));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), field);
    await expectUnchanged(joelCase.id, before);
  });

  it('a case id that is not a UUID is 422', async () => {
    expectProblem(await decide('not-a-uuid', approve(1)), 422, 'VALIDATION_FAILED');
  });

  it('a case id that does not exist is 404', async () => {
    expectProblem(await decide(randomUUID(), approve(1)), 404, 'NOT_FOUND');
  });

  it('a request with no session is 401 and nothing is stored', async () => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await testApp
      .http()
      .post(v1(`/applications/${joelCase.id}/approval-decision`))
      .set('Idempotency-Key', randomUUID())
      .send(approve(joelCase.version));

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    await expectUnchanged(joelCase.id, before);
  });

  it('an approval from a stale page is 409 CONCURRENT_UPDATE telling the approver to reload, and nothing is stored', async () => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, approve(joelCase.version - 1));

    const problem = expectProblem(response, 409, 'CONCURRENT_UPDATE');
    expect(problem.detail.toLowerCase()).toContain('reload');
    await expectUnchanged(joelCase.id, before);
  });

  it('an approval from a version ahead of the case is 409 CONCURRENT_UPDATE as well', async () => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, approve(joelCase.version + 1));

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    await expectUnchanged(joelCase.id, before);
  });
});

// ===========================================================================
// Authority is checked on the amount being approved and the grade
// ===========================================================================

describe('credit-approval: authority is checked on the amount being approved and the grade', () => {
  it("Above the approver's limit: Ben Castro approving 480000.00 is 403 AUTHORITY_EXCEEDED with the exact detail, and the case is still RECOMMENDED with the same version and no new history", async () => {
    const rafaelCase = await rafaelRecommended();
    expect(rafaelCase.recommendations?.[0]).toMatchObject({ decision: 'approve', amount: '480000.00', tenorMonths: 36 });
    expect(rafaelCase.decision.grade).toBe('B');
    const before = await stored(rafaelCase.id);

    const response = await decide(rafaelCase.id, approve(rafaelCase.version), { token: tokens.ben });

    const problem = expectProblem(response, 403, 'AUTHORITY_EXCEEDED');
    expect(problem.detail).toBe('₱480,000.00 is above your approval authority of ₱250,000.00. An approver with a higher authority must decide this case.');
    await expectUnchanged(rafaelCase.id, before);
    expect(before).toMatchObject({ status: 'RECOMMENDED', version: rafaelCase.version, decisions: 0 });
  });

  it('Within a higher authority: after Ben Castro is refused, Rina Aquino approves the same case with the authority applied "up to 1000000.00 for grades A, B, C"', async () => {
    const rafaelCase = await rafaelRecommended();
    await decide(rafaelCase.id, approve(rafaelCase.version), { token: tokens.ben });

    const response = await decide(rafaelCase.id, approve(rafaelCase.version), { token: tokens.rina });

    expect(response.status).toBe(200);
    const detail = decidedCase(response);
    expect(detail.status).toBe('APPROVED');
    expect(detail.approverDecisions?.[0]?.authority).toEqual({ maxAmount: '1000000.00', grades: ['A', 'B', 'C'] });
    expect(detail.approverDecisions).toHaveLength(1);
  });

  it('a refused approval does not use up the idempotency key: the same key then works for an approver whose authority covers it', async () => {
    const rafaelCase = await rafaelRecommended();
    const key = randomUUID();

    const refused = await decide(rafaelCase.id, approve(rafaelCase.version), { token: tokens.ben, key });
    const accepted = await decide(rafaelCase.id, approve(rafaelCase.version), { token: tokens.rina, key });

    expectProblem(refused, 403, 'AUTHORITY_EXCEEDED');
    expect(accepted.status).toBe(200);
    expect(accepted.headers['idempotent-replayed']).toBeUndefined();
  });

  it('Checked on the counter-offer amount, not the request: Rafael Gomez asked for 500000.00, the counter-offer is 240000.00, and Ben Castro approves it', async () => {
    const rafaelCase = await recommended(rafael, (version) => counterOffer(version, { amount: '240000.00', tenorMonths: 36 }));
    expect(rafaelCase.amount).toBe('500000.00');

    const response = await decide(rafaelCase.id, approve(rafaelCase.version), { token: tokens.ben });

    expect(response.status).toBe(200);
    expect(decidedCase(response).status).toBe('APPROVED');
    expect(decidedCase(response).approverDecisions?.[0]).toMatchObject({ amount: '240000.00', authority: { maxAmount: '250000.00' } });
  });

  it('Exactly on the limit: a counter-offer of 250000.00, grade B, is approved by Ben Castro', async () => {
    const rafaelCase = await recommended(rafael, (version) => counterOffer(version, { amount: '250000.00', tenorMonths: 36 }));
    expect(rafaelCase.decision.grade).toBe('B');

    const response = await decide(rafaelCase.id, approve(rafaelCase.version), { token: tokens.ben });

    expect(response.status).toBe(200);
    expect(decidedCase(response).status).toBe('APPROVED');
  });

  it('one centavo above the limit: 250000.01 is 403 AUTHORITY_EXCEEDED naming both amounts, and nothing is stored', async () => {
    const rafaelCase = await recommended(rafael, (version) => counterOffer(version, { amount: '250000.01', tenorMonths: 36 }));
    const before = await stored(rafaelCase.id);

    const response = await decide(rafaelCase.id, approve(rafaelCase.version), { token: tokens.ben });

    const problem = expectProblem(response, 403, 'AUTHORITY_EXCEEDED');
    expect(problem.detail).toBe(REVIEW_MESSAGES.amountAboveAuthorityDetail('250000.01', '250000.00'));
    expect(problem.detail).toContain('₱250,000.01');
    await expectUnchanged(rafaelCase.id, before);
  });

  it('one centavo below the limit: 249999.99 is approved by Ben Castro', async () => {
    const rafaelCase = await recommended(rafael, (version) => counterOffer(version, { amount: '249999.99', tenorMonths: 36 }));

    const response = await decide(rafaelCase.id, approve(rafaelCase.version), { token: tokens.ben });

    expect(response.status).toBe(200);
  });

  it('Grade outside the approver\'s grades: an approver with up to 1000000.00 for grades A and B only is 403 AUTHORITY_EXCEEDED on a grade C case for 120000.00', async () => {
    const joelCase = await joelRecommended();
    expect(joelCase.decision.grade).toBe('C');
    const before = await stored(joelCase.id);
    const fixture = await becomeApprover('ella', { maxAmount: '1000000.00', grades: ['A', 'B'] });
    try {
      const response = await decide(joelCase.id, approve(joelCase.version), { token: fixture.token });

      const problem = expectProblem(response, 403, 'AUTHORITY_EXCEEDED');
      expect(problem.detail).toBe(REVIEW_MESSAGES.gradeOutsideAuthorityDetail('C', ['A', 'B']));
      expect(problem.detail).toContain('Grade C is outside your approval grades (A, B)');
      await expectUnchanged(joelCase.id, before);
    } finally {
      await fixture.restore();
    }
  });

  it('the same grade A and B approver can approve a grade B case within the limit', async () => {
    const rafaelCase = await recommended(rafael, (version) => counterOffer(version, { amount: '240000.00', tenorMonths: 36 }));
    const fixture = await becomeApprover('ella', { maxAmount: '1000000.00', grades: ['A', 'B'] });
    try {
      const response = await decide(rafaelCase.id, approve(rafaelCase.version), { token: fixture.token });

      expect(response.status).toBe(200);
      expect(decidedCase(response).approverDecisions?.[0]?.authority).toEqual({ maxAmount: '1000000.00', grades: ['A', 'B'] });
    } finally {
      await fixture.restore();
    }
  });

  it('Approver without an authority: 403 AUTHORITY_EXCEEDED with "You have no approval authority recorded." and nothing is stored', async () => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);
    const fixture = await becomeApprover('marco', null);
    try {
      const response = await decide(joelCase.id, approve(joelCase.version), { token: fixture.token });

      const problem = expectProblem(response, 403, 'AUTHORITY_EXCEEDED');
      expect(problem.detail).toBe('You have no approval authority recorded.');
      await expectUnchanged(joelCase.id, before);
    } finally {
      await fixture.restore();
    }
  });

  it('an approver without an authority may still decline: declining is not checked against authority', async () => {
    const nicoCase = await nicoRecommendedDecline();
    const fixture = await becomeApprover('marco', null);
    try {
      const declined = await decide(nicoCase.id, declineIt(nicoCase.version), { token: fixture.token });

      expect(declined.status).toBe(200);
      expect(decidedCase(declined).status).toBe('DECLINED');
    } finally {
      await fixture.restore();
    }
  });

  it('an approver without an authority may still return: returning is not checked against authority', async () => {
    const joelCase = await joelRecommended();
    const fixture = await becomeApprover('marco', null);
    try {
      const returned = await decide(joelCase.id, returnIt(joelCase.version), { token: fixture.token });

      expect(returned.status).toBe(200);
      expect((await stored(joelCase.id)).status).toBe('REFERRED');
    } finally {
      await fixture.restore();
    }
  });

  it('declining is not checked against the amount: Ben Castro declines Rafael Gomez at 480000.00, above his authority', async () => {
    const rafaelCase = await rafaelRecommended();

    const response = await decide(rafaelCase.id, declineIt(rafaelCase.version), { token: tokens.ben });

    expect(response.status).toBe(200);
    expect(decidedCase(response).status).toBe('DECLINED');
  });

  it('returning is not checked against the amount: Ben Castro returns Rafael Gomez at 480000.00, above his authority', async () => {
    const rafaelCase = await rafaelRecommended();

    const response = await decide(rafaelCase.id, returnIt(rafaelCase.version), { token: tokens.ben });

    expect(response.status).toBe(200);
    expect(decidedCase(response).status).toBe('REFERRED');
  });

  it('the approver reads whether their authority covers the case: Ben Castro on Rafael Gomez at 480000.00 sees approve unavailable with the reason', async () => {
    const rafaelCase = await rafaelRecommended();

    const detail = await readCase(testApp, tokens.ben, rafaelCase.id);

    expect(detail.viewerAuthority).toEqual({
      maxAmount: '250000.00',
      grades: ['A', 'B', 'C'],
      covers: false,
      reason: '₱480,000.00 is above your approval authority of ₱250,000.00.',
    });
    expect(detail.actions).toMatchObject({ decide: true, recommend: false });
  });

  it('the approver reads that their authority covers Joel Reyes at 120000.00 with no reason', async () => {
    const joelCase = await joelRecommended();

    const detail = await readCase(testApp, tokens.ben, joelCase.id);

    expect(detail.viewerAuthority).toEqual({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null });
  });

  it('a loan officer reading a RECOMMENDED case sees no viewer authority and no decide action', async () => {
    const joelCase = await joelRecommended();

    const detail = await readCase(testApp, tokens.paolo, joelCase.id);

    expect(detail.viewerAuthority ?? null).toBeNull();
    expect(detail.actions?.decide).toBe(false);
  });
});

// ===========================================================================
// Each approval keeps the authority it was checked against
// ===========================================================================

describe('credit-approval: each approval keeps the authority it was checked against', () => {
  it('Authority changes after an approval: the approval still shows 1000000.00 for grades A, B, C after her limit drops to 500000.00', async () => {
    const joelCase = await joelRecommended();
    await decide(joelCase.id, approve(joelCase.version));
    const restore = await changeRinaAuthority('500000.00');
    try {
      const detail = await readCase(testApp, tokens.rina, joelCase.id);

      expect(detail.approverDecisions?.[0]?.authority).toEqual({ maxAmount: '1000000.00', grades: ['A', 'B', 'C'] });
      expect(detail.approverDecisions?.[0]?.authority?.maxAmount).not.toBe('500000.00');
    } finally {
      await restore();
    }
  });

  it('a lowered authority applies to the next approval: with 100000.00 Rina Aquino is refused 120000.00 and the refusal names her current limit', async () => {
    const joelCase = await joelRecommended();
    const restore = await changeRinaAuthority('100000.00');
    try {
      const response = await decide(joelCase.id, approve(joelCase.version));

      const problem = expectProblem(response, 403, 'AUTHORITY_EXCEEDED');
      expect(problem.detail).toBe(REVIEW_MESSAGES.amountAboveAuthorityDetail('120000.00', '100000.00'));
    } finally {
      await restore();
    }
  });
});

// ===========================================================================
// The recommender cannot decide their own recommendation
// ===========================================================================

describe('credit-approval: the recommender cannot decide their own recommendation', () => {
  it.each([
    ['approve', (version: number) => approve(version)],
    ['decline', (version: number) => declineIt(version)],
    ['return', (version: number) => returnIt(version)],
  ] as const)(
    'Loan officer who became an approver decides his own recommendation: Paolo Tan\'s %s is 403 SELF_APPROVAL_NOT_ALLOWED and the case is still RECOMMENDED',
    async (_decision, body) => {
      const joelCase = await joelRecommended();
      const before = await stored(joelCase.id);
      const fixture = await becomeApprover('paolo', { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] });
      try {
        const response = await decide(joelCase.id, body(joelCase.version), { token: fixture.token });

        const problem = expectProblem(response, 403, 'SELF_APPROVAL_NOT_ALLOWED');
        expect(problem.detail).toBe('You made this recommendation, so another approver must decide it.');
        await expectUnchanged(joelCase.id, before);
        expect(before.status).toBe('RECOMMENDED');
      } finally {
        await fixture.restore();
      }
    },
  );

  it('the recommender is refused even when no other approver has the authority, and another approver can then decide it', async () => {
    const joelCase = await joelRecommended();
    const fixture = await becomeApprover('paolo', { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] });
    try {
      const own = await decide(joelCase.id, approve(joelCase.version), { token: fixture.token });
      const other = await decide(joelCase.id, approve(joelCase.version), { token: tokens.rina });

      expectProblem(own, 403, 'SELF_APPROVAL_NOT_ALLOWED');
      expect(other.status).toBe(200);
    } finally {
      await fixture.restore();
    }
  });

  it('the self check wins over the authority check: a recommender with no authority row is told SELF_APPROVAL_NOT_ALLOWED', async () => {
    const joelCase = await joelRecommended();
    const fixture = await becomeApprover('paolo', null);
    try {
      const response = await decide(joelCase.id, approve(joelCase.version), { token: fixture.token });

      expectProblem(response, 403, 'SELF_APPROVAL_NOT_ALLOWED');
    } finally {
      await fixture.restore();
    }
  });

  it('a recommender who is refused leaves no approver decision and no history entry', async () => {
    const joelCase = await joelRecommended();
    const fixture = await becomeApprover('paolo', { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] });
    try {
      await decide(joelCase.id, approve(joelCase.version), { token: fixture.token });
      await decide(joelCase.id, declineIt(joelCase.version), { token: fixture.token });
      await decide(joelCase.id, returnIt(joelCase.version), { token: fixture.token });

      const after = await stored(joelCase.id);
      expect(after.decisions).toBe(0);
      expect(after.history).toBe(joelCase.history.length);
      expect(after.version).toBe(joelCase.version);
    } finally {
      await fixture.restore();
    }
  });

  it('after a return and a new recommendation by another officer, the first officer is no longer the recommender and may decide', async () => {
    const joelCase = await joelRecommended();
    const returned = await returnAndReload(joelCase.id, joelCase.version);
    // Rina Aquino becomes a loan officer for this test and makes the new recommendation, so Paolo Tan is free to decide it.
    await setUserRole(testApp, SEED_IDS.staff.rinaAquino, 'loan_officer');
    testApp.clock.advanceSeconds(61);
    const rinaOfficer = (await signIn(testApp, STAFF.rina.email, STAFF.rina.console)).accessToken;
    const paoloApprover = await becomeApprover('paolo', { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] });
    try {
      const again = await recommend(joelCase.id, counterOffer(returned.version, { tenorMonths: 24 }), rinaOfficer);
      expect(again.status).toBe(200);

      const response = await decide(joelCase.id, approve(decidedCase(again).version), { token: paoloApprover.token });

      expect(response.status).toBe(200);
      expect(decidedCase(response).status).toBe('APPROVED');
    } finally {
      await paoloApprover.restore();
      await setUserRole(testApp, SEED_IDS.staff.rinaAquino, 'approver');
    }
  });
});

// ===========================================================================
// An approver declines a recommended case with a reason
// ===========================================================================

describe('credit-approval: an approver declines a recommended case with a reason', () => {
  it('Approver declines: Rina Aquino declining Nico Villareal with RVW_AFFORDABILITY and a note makes the case DECLINED with her reason and note', async () => {
    const nicoCase = await nicoRecommendedDecline();

    const response = await decide(nicoCase.id, declineIt(nicoCase.version, { note: 'Debt burden too high.' }));

    expect(response.status).toBe(200);
    const detail = decidedCase(response);
    expect(detail.status).toBe('DECLINED');
    expect(detail.approverDecisions?.[0]).toMatchObject({
      decision: 'decline',
      amount: null,
      tenorMonths: null,
      grade: null,
      authority: null,
      reasonCode: 'RVW_AFFORDABILITY',
      reasonText: REVIEW_REASON_TEXT.RVW_AFFORDABILITY,
      note: 'Debt burden too high.',
      approver: { displayName: STAFF.rina.name, roleLabel: 'Approver' },
    });
  });

  it('Approver declines: the newest history entry is "Recommended to Declined" by Rina Aquino, Approver, with the reason code and the note', async () => {
    const nicoCase = await nicoRecommendedDecline();

    await decide(nicoCase.id, declineIt(nicoCase.version, { reasonCode: 'RVW_POLICY', note: 'Outside lending policy.' }));

    const [newest] = (await readCase(testApp, tokens.rina, nicoCase.id)).history;
    expect(newest).toMatchObject({
      fromStatus: 'RECOMMENDED',
      toStatus: 'DECLINED',
      actor: { displayName: STAFF.rina.name, roleLabel: 'Approver' },
    });
    expect(newest?.reason).toContain('RVW_POLICY');
    expect(newest?.reason).toContain('Outside lending policy.');
  });

  it('a decline stores no terms and no authority: the row has null amount, grade and authority', async () => {
    const nicoCase = await nicoRecommendedDecline();

    await decide(nicoCase.id, declineIt(nicoCase.version));

    const rows = await (await ownerConnection(testApp.app)).query(
      'SELECT decision, amount, tenor_months, grade, authority_id, authority_max_amount, authority_grades FROM approval_decisions WHERE application_id = $1',
      [nicoCase.id],
    );
    expect(rows).toEqual([
      { decision: 'decline', amount: null, tenor_months: null, grade: null, authority_id: null, authority_max_amount: null, authority_grades: null },
    ]);
  });

  it('an approver may decline a case whose recommendation was an approval', async () => {
    const joelCase = await joelRecommended();

    const response = await decide(joelCase.id, declineIt(joelCase.version), { token: tokens.ben });

    expect(response.status).toBe(200);
    expect(decidedCase(response).status).toBe('DECLINED');
  });

  it.each([
    ['no note', undefined],
    ['an empty note', ''],
    ['only spaces', '   '],
    ['only line breaks and tabs', '\n\t \n'],
    ['a null note', null],
  ])('Decline without a note (%s): 422 with a field error for note and the case is unchanged', async (_label, note) => {
    const nicoCase = await nicoRecommendedDecline();
    const before = await stored(nicoCase.id);

    const response = await decide(nicoCase.id, declineIt(nicoCase.version, { note }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'note', REVIEW_MESSAGES.noteRequired);
    await expectUnchanged(nicoCase.id, before);
  });

  it('a decline with a note but no reason code is 422 with a field error for reasonCode only', async () => {
    const nicoCase = await nicoRecommendedDecline();
    const before = await stored(nicoCase.id);

    const response = await decide(nicoCase.id, declineIt(nicoCase.version, { reasonCode: undefined }));

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toEqual(['reasonCode']);
    await expectUnchanged(nicoCase.id, before);
  });

  it('a decline with neither reason code nor note is 422 for both fields', async () => {
    const nicoCase = await nicoRecommendedDecline();

    const response = await decide(nicoCase.id, { version: nicoCase.version, decision: 'decline' });

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED')).sort()).toEqual(['note', 'reasonCode']);
  });

  it.each(['RVW_GUT_FEEL', 'rvw_policy', '', 'REF_DTI', 'KO_SANCTIONS'])(
    'an unknown reason code "%s" on a decline is 422 with a field error for reasonCode and nothing is stored',
    async (reasonCode) => {
      const nicoCase = await nicoRecommendedDecline();
      const before = await stored(nicoCase.id);

      const response = await decide(nicoCase.id, declineIt(nicoCase.version, { reasonCode }));

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'reasonCode');
      await expectUnchanged(nicoCase.id, before);
    },
  );

  it.each(['RVW_AFFORDABILITY', 'RVW_CREDIT_HISTORY', 'RVW_INCOME_EVIDENCE', 'RVW_POLICY', 'RVW_OTHER'] as const)(
    'reason code %s is accepted on a decline and shows its fixed wording',
    async (reasonCode) => {
      const nicoCase = await nicoRecommendedDecline();

      const response = await decide(nicoCase.id, declineIt(nicoCase.version, { reasonCode }));

      expect(response.status).toBe(200);
      expect(decidedCase(response).approverDecisions?.[0]?.reasonText).toBe(REVIEW_REASON_TEXT[reasonCode]);
    },
  );

  it('a note of exactly 1000 characters is accepted on a decline', async () => {
    const nicoCase = await nicoRecommendedDecline();

    const response = await decide(nicoCase.id, declineIt(nicoCase.version, { note: 'n'.repeat(1000) }));

    expect(response.status).toBe(200);
  });

  it('a note of 1001 characters is 422 with a field error for note and nothing is stored', async () => {
    const nicoCase = await nicoRecommendedDecline();
    const before = await stored(nicoCase.id);

    const response = await decide(nicoCase.id, declineIt(nicoCase.version, { note: 'n'.repeat(1001) }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'note', REVIEW_MESSAGES.noteTooLong);
    await expectUnchanged(nicoCase.id, before);
  });

  it('a note sent as a number is 422 with a field error for note', async () => {
    const nicoCase = await nicoRecommendedDecline();

    const response = await decide(nicoCase.id, declineIt(nicoCase.version, { note: 12345 }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'note');
  });

  it('a declined case is closed: a later approve, decline or return is 409 INVALID_STATUS_TRANSITION', async () => {
    const nicoCase = await nicoRecommendedDecline();
    const declined = decidedCase(await decide(nicoCase.id, declineIt(nicoCase.version)));
    const before = await stored(nicoCase.id);

    const responses = [
      await decide(nicoCase.id, approve(declined.version)),
      await decide(nicoCase.id, declineIt(declined.version)),
      await decide(nicoCase.id, returnIt(declined.version)),
    ];

    for (const response of responses) {
      expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    }
    await expectUnchanged(nicoCase.id, before);
  });

  it('a loan officer cannot recommend again on a DECLINED case: it is closed', async () => {
    const nicoCase = await nicoRecommendedDecline();
    const declined = decidedCase(await decide(nicoCase.id, declineIt(nicoCase.version)));

    const response = await recommend(nicoCase.id, recommendDecline(declined.version));

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
  });

  it("A declined applicant can apply again: Nico Villareal's only application is DECLINED, and Paolo Tan's new one is accepted and decided", async () => {
    const nicoCase = await nicoRecommendedDecline();
    await decide(nicoCase.id, declineIt(nicoCase.version));

    const again = await submit(testApp, tokens.paolo, nico);

    expect(again.id).not.toBe(nicoCase.id);
    expect(['AUTO_APPROVED', 'AUTO_DECLINED', 'REFERRED']).toContain(again.status);
    expect(again.decision.outcome).toBeDefined();
  });
});

// ===========================================================================
// An approver returns a case to the loan officer
// ===========================================================================

describe('credit-approval: an approver returns a case to the loan officer', () => {
  it('Return and recommend again: Ben Castro returns it, the case is REFERRED and the newest history entry is "Recommended to Referred for review" by Ben Castro with his note', async () => {
    const joelCase = await joelRecommended();

    const response = await decide(joelCase.id, returnIt(joelCase.version), { token: tokens.ben });

    expect(response.status).toBe(200);
    expect(decidedCase(response).status).toBe('REFERRED');
    const [newest] = (await readCase(testApp, tokens.paolo, joelCase.id)).history;
    expect(newest).toMatchObject({
      fromStatus: 'RECOMMENDED',
      toStatus: 'REFERRED',
      actor: { displayName: STAFF.ben.name, roleLabel: 'Approver' },
    });
    expect(newest?.reason).toContain(RETURN_NOTE);
  });

  it('Return and recommend again: Paolo Tan recommends 120000.00 over 24 months and the case shows both recommendations, newest first', async () => {
    const joelCase = await joelRecommended();
    const returned = await returnAndReload(joelCase.id, joelCase.version);

    const response = await recommend(joelCase.id, counterOffer(returned.version, { tenorMonths: 24 }));

    expect(response.status).toBe(200);
    const detail = decidedCase(response);
    expect(detail.status).toBe('RECOMMENDED');
    expect(detail.recommendations?.map((rec) => [rec.sequence, rec.tenorMonths])).toEqual([
      [2, 24],
      [1, 36],
    ]);
    expect(detail.approverDecisions).toHaveLength(1);
    expect(detail.approverDecisions?.[0]).toMatchObject({ decision: 'return', note: RETURN_NOTE, recommendationId: joelCase.recommendations?.[0]?.id });
  });

  it('a return stores no terms and no reason code, and keeps the earlier recommendation', async () => {
    const joelCase = await joelRecommended();

    await decide(joelCase.id, returnIt(joelCase.version), { token: tokens.ben });

    const connection = await ownerConnection(testApp.app);
    const rows = await connection.query(
      'SELECT decision, amount, grade, authority_id, reason_code, note FROM approval_decisions WHERE application_id = $1',
      [joelCase.id],
    );
    expect(rows).toEqual([{ decision: 'return', amount: null, grade: null, authority_id: null, reason_code: null, note: RETURN_NOTE }]);
    const [{ n }] = await connection.query('SELECT count(*)::int AS n FROM recommendations WHERE application_id = $1', [joelCase.id]);
    expect(n).toBe(1);
  });

  it.each([
    ['no note', undefined],
    ['an empty note', ''],
    ['only spaces', '   '],
    ['a null note', null],
  ])('Return without a note (%s): 422 with a field error for note and nothing changes', async (_label, note) => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, returnIt(joelCase.version, { note }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'note', REVIEW_MESSAGES.noteRequired);
    await expectUnchanged(joelCase.id, before);
  });

  it('a return with a reason code is 422 with a field error for reasonCode, because a reason code belongs to a decline', async () => {
    const joelCase = await joelRecommended();

    const response = await decide(joelCase.id, returnIt(joelCase.version, { reasonCode: 'RVW_POLICY' }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'reasonCode');
  });

  it('a return note of 1001 characters is 422 with a field error for note and nothing is stored', async () => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, returnIt(joelCase.version, { note: 'n'.repeat(1001) }));

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'note', REVIEW_MESSAGES.noteTooLong);
    await expectUnchanged(joelCase.id, before);
  });

  it('a return note of exactly 1000 characters is stored and the case is REFERRED', async () => {
    const joelCase = await joelRecommended();

    await decide(joelCase.id, returnIt(joelCase.version, { note: 'n'.repeat(1000) }));

    expect(await stored(joelCase.id)).toMatchObject({ status: 'REFERRED', decisions: 1 });
  });

  it('a returned case is back with the loan officer, outside the approver view: a second decision is refused and stores nothing', async () => {
    const joelCase = await joelRecommended();
    const returned = await returnAndReload(joelCase.id, joelCase.version);
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, approve(returned.version));

    expect([403, 409]).toContain(response.status);
    expect(['ROLE_NOT_ALLOWED', 'INVALID_STATUS_TRANSITION']).toContain((response.body as ProblemBody).code);
    await expectUnchanged(joelCase.id, before);
  });

  it('a case that was never recommended cannot be approved: a REFERRED case is refused and stores nothing', async () => {
    const referred = await submit(testApp, tokens.paolo, joel);
    const before = await stored(referred.id);

    const response = await decide(referred.id, approve(referred.version));

    expect([403, 409]).toContain(response.status);
    await expectUnchanged(referred.id, before);
  });
});

// ===========================================================================
// Only an approver decides, from RECOMMENDED, on the current version
// ===========================================================================

describe('credit-approval: only an approver decides, from RECOMMENDED, on the current version', () => {
  it('Loan officer tries to approve: Paolo Tan gets 403 ROLE_NOT_ALLOWED and the case is unchanged', async () => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, approve(joelCase.version), { token: tokens.paolo });

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    await expectUnchanged(joelCase.id, before);
  });

  it.each([
    ['a decline', (version: number) => declineIt(version)],
    ['a return', (version: number) => returnIt(version)],
  ] as const)('a loan officer sending %s is 403 ROLE_NOT_ALLOWED too', async (_label, body) => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, body(joelCase.version), { token: tokens.paolo });

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    await expectUnchanged(joelCase.id, before);
  });

  it.each([
    ['Marco Bautista (loan operations)', 'marco'],
    ['Ella Reyes (loan operations supervisor)', 'ella'],
    ['Leo Santiago (tenant administrator)', 'leo'],
  ] as const)('%s is refused 403 ROLE_NOT_ALLOWED and nothing is stored', async (_label, who) => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, approve(joelCase.version), { token: tokens[who] });

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    await expectUnchanged(joelCase.id, before);
  });

  it('a refused role does not use up the idempotency key', async () => {
    const joelCase = await joelRecommended();
    const key = randomUUID();

    const refused = await decide(joelCase.id, approve(joelCase.version), { token: tokens.paolo, key });
    const accepted = await decide(joelCase.id, approve(joelCase.version), { key });

    expectProblem(refused, 403, 'ROLE_NOT_ALLOWED');
    expect(accepted.status).toBe(200);
    expect(accepted.headers['idempotent-replayed']).toBeUndefined();
  });

  it('Approving an already approved case: Ben Castro with a new key gets 409 INVALID_STATUS_TRANSITION and nothing changes', async () => {
    const joelCase = await joelRecommended();
    const approved = decidedCase(await decide(joelCase.id, approve(joelCase.version)));
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, approve(approved.version), { token: tokens.ben });

    expectProblem(response, 409, 'INVALID_STATUS_TRANSITION');
    await expectUnchanged(joelCase.id, before);
    expect(before.decisions).toBe(1);
  });

  it('a stale version on an already approved case is 409 CONCURRENT_UPDATE: the version is checked before the status (design D3)', async () => {
    const joelCase = await joelRecommended();
    decidedCase(await decide(joelCase.id, approve(joelCase.version)));
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, approve(joelCase.version), { token: tokens.ben });

    expectProblem(response, 409, 'CONCURRENT_UPDATE');
    await expectUnchanged(joelCase.id, before);
  });

  it('declining or returning an already approved case is 409 INVALID_STATUS_TRANSITION', async () => {
    const joelCase = await joelRecommended();
    const approved = decidedCase(await decide(joelCase.id, approve(joelCase.version)));

    const declined = await decide(joelCase.id, declineIt(approved.version), { token: tokens.ben });
    const returned = await decide(joelCase.id, returnIt(approved.version), { token: tokens.ben });

    expectProblem(declined, 409, 'INVALID_STATUS_TRANSITION');
    expectProblem(returned, 409, 'INVALID_STATUS_TRANSITION');
  });

  it('Two approvers decide at the same time: Rina approves and Ben declines from the same version, exactly one decision is stored and the other is 409', async () => {
    const joelCase = await joelRecommended();

    const [approved, declined] = await Promise.all([
      decide(joelCase.id, approve(joelCase.version), { token: tokens.rina }),
      decide(joelCase.id, declineIt(joelCase.version), { token: tokens.ben }),
    ]);

    expect([approved.status, declined.status].sort()).toEqual([200, 409]);
    const loser = approved.status === 409 ? approved : declined;
    // Both sent the version they read before either decided. The version is checked before the status (design D3), so the
    // loser is told to reload whether it lost inside the transaction or arrived after the winner committed.
    expect((loser.body as ProblemBody).code).toBe('CONCURRENT_UPDATE');
    const after = await stored(joelCase.id);
    expect(after.decisions).toBe(1);
    expect(after.history).toBe(joelCase.history.length + 1);
    expect(after.status).toBe(approved.status === 200 ? 'APPROVED' : 'DECLINED');
    const moves = await (await ownerConnection(testApp.app)).query(
      "SELECT count(*)::int AS n FROM case_events WHERE application_id = $1 AND from_status = 'RECOMMENDED'",
      [joelCase.id],
    );
    expect(moves[0].n).toBe(1);
  });

  it.each([
    ['two approvals with different keys', 'approve', 'approve'],
    ['an approval and a return', 'approve', 'return'],
    ['a decline and a return', 'decline', 'return'],
  ] as const)('%s from the same version store exactly one decision and one is a 409', async (_label, first, second) => {
    const joelCase = await joelRecommended();
    const body = (kind: 'approve' | 'decline' | 'return'): Record<string, unknown> =>
      kind === 'approve' ? approve(joelCase.version) : kind === 'decline' ? declineIt(joelCase.version) : returnIt(joelCase.version);

    const responses = await Promise.all([
      decide(joelCase.id, body(first), { token: tokens.rina }),
      decide(joelCase.id, body(second), { token: tokens.ben }),
    ]);

    // The winner's own answer is not checked here (a winning return is covered by its own tests); the loser is.
    expect(responses.filter((response) => response.status === 409)).toHaveLength(1);
    const after = await stored(joelCase.id);
    expect(after.decisions).toBe(1);
    expect(after.history).toBe(joelCase.history.length + 1);
  });

  it('a concurrent loser leaves no trace: the stored decision is the winner\'s own', async () => {
    const joelCase = await joelRecommended();

    const [a, b] = await Promise.all([
      decide(joelCase.id, approve(joelCase.version), { token: tokens.rina }),
      decide(joelCase.id, declineIt(joelCase.version), { token: tokens.ben }),
    ]);

    const [row] = await (await ownerConnection(testApp.app)).query('SELECT approver_id, decision FROM approval_decisions WHERE application_id = $1', [joelCase.id]);
    const winner = a.status === 200 ? { approver_id: SEED_IDS.staff.rinaAquino, decision: 'approve' } : { approver_id: SEED_IDS.staff.benCastro, decision: 'decline' };
    expect(b.status === 200 || a.status === 200).toBe(true);
    expect(row).toEqual(winner);
  });
});

// ===========================================================================
// Approver decisions are idempotent
// ===========================================================================

describe('credit-approval: approver decisions are idempotent', () => {
  it('Approve sent twice: the second is 200 with the same approval and Idempotent-Replayed true; one approval and one "Recommended to Approved" history entry', async () => {
    const joelCase = await joelRecommended();
    const key = randomUUID();
    const body = approve(joelCase.version);

    const first = await decide(joelCase.id, body, { key });
    const second = await decide(joelCase.id, body, { key });

    expect(first.status).toBe(200);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(second.status).toBe(200);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(decidedCase(second).approverDecisions).toEqual(decidedCase(first).approverDecisions);
    expect(decidedCase(second).status).toBe('APPROVED');
    const detail = await readCase(testApp, tokens.rina, joelCase.id);
    expect(detail.approverDecisions).toHaveLength(1);
    expect(detail.history.filter((entry) => entry.fromStatus === 'RECOMMENDED' && entry.toStatus === 'APPROVED')).toHaveLength(1);
  });

  it('a replay does not bump the case version or add history', async () => {
    const joelCase = await joelRecommended();
    const key = randomUUID();
    const body = approve(joelCase.version);
    await decide(joelCase.id, body, { key });
    const after = await stored(joelCase.id);

    await decide(joelCase.id, body, { key });
    await decide(joelCase.id, body, { key });

    await expectUnchanged(joelCase.id, after);
  });

  it('a replay of a decline is 200 with the replay header and one decision', async () => {
    const nicoCase = await nicoRecommendedDecline();
    const key = randomUUID();
    const body = declineIt(nicoCase.version);
    await decide(nicoCase.id, body, { key });

    const replay = await decide(nicoCase.id, body, { key });

    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(decidedCase(replay).status).toBe('DECLINED');
    expect((await stored(nicoCase.id)).decisions).toBe(1);
  });

  it('a replay after the case moved on still answers with the original result, not a status error', async () => {
    const joelCase = await joelRecommended();
    const key = randomUUID();
    const body = returnIt(joelCase.version);
    await decide(joelCase.id, body, { key, token: tokens.ben });
    // Paolo Tan recommends again, so the case is back in RECOMMENDED at a later version.
    const returned = await readCase(testApp, tokens.paolo, joelCase.id);
    await recommend(joelCase.id, counterOffer(returned.version, { tenorMonths: 24 }));

    const replay = await decide(joelCase.id, body, { key, token: tokens.ben });

    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
  });

  it('Approver decision without an idempotency key: 422 with a field error for Idempotency-Key and the case is unchanged', async () => {
    const joelCase = await joelRecommended();
    const before = await stored(joelCase.id);

    const response = await decide(joelCase.id, approve(joelCase.version), { key: null });

    expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
    await expectUnchanged(joelCase.id, before);
  });

  it.each(['not-a-uuid', '12345', '', 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz', 'a1000000-0000-4000-8000-00000000030'])(
    'an Idempotency-Key of "%s" is not a UUID: 422 with a field error for Idempotency-Key and nothing is stored',
    async (key) => {
      const joelCase = await joelRecommended();
      const before = await stored(joelCase.id);

      const response = await decide(joelCase.id, approve(joelCase.version), { key });

      expectFieldError(expectProblem(response, 422, 'VALIDATION_FAILED'), 'Idempotency-Key');
      await expectUnchanged(joelCase.id, before);
    },
  );

  it('Same key, different decision: Rina Aquino approved with key K and sends a decline with key K, 409 IDEMPOTENCY_KEY_REUSED and nothing changes', async () => {
    const joelCase = await joelRecommended();
    const key = randomUUID();
    const approved = decidedCase(await decide(joelCase.id, approve(joelCase.version), { key }));
    const after = await stored(joelCase.id);

    const response = await decide(joelCase.id, declineIt(approved.version), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    await expectUnchanged(joelCase.id, after);
    expect(after.status).toBe('APPROVED');
  });

  it('the same key with only the note changed is 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const nicoCase = await nicoRecommendedDecline();
    const key = randomUUID();
    await decide(nicoCase.id, declineIt(nicoCase.version, { note: 'First note.' }), { key });

    const response = await decide(nicoCase.id, declineIt(nicoCase.version, { note: 'Second note.' }), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
  });

  it('the same key and body sent by another approver is 409 IDEMPOTENCY_KEY_REUSED and the original is untouched', async () => {
    const joelCase = await joelRecommended();
    const key = randomUUID();
    const body = approve(joelCase.version);
    await decide(joelCase.id, body, { key, token: tokens.rina });
    const after = await stored(joelCase.id);

    const response = await decide(joelCase.id, body, { key, token: tokens.ben });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    await expectUnchanged(joelCase.id, after);
  });

  it('a key already used on one case is 409 IDEMPOTENCY_KEY_REUSED on another case, and the other case is unchanged', async () => {
    const joelCase = await joelRecommended();
    const nicoCase = await nicoRecommendedDecline();
    const key = randomUUID();
    await decide(joelCase.id, approve(joelCase.version), { key });
    const before = await stored(nicoCase.id);

    const response = await decide(nicoCase.id, declineIt(nicoCase.version), { key });

    expectProblem(response, 409, 'IDEMPOTENCY_KEY_REUSED');
    await expectUnchanged(nicoCase.id, before);
  });

  it('two simultaneous sends of the same approval store exactly one approval, both answer 200 and one is marked as a replay', async () => {
    const joelCase = await joelRecommended();
    const key = randomUUID();
    const body = approve(joelCase.version);

    const [a, b] = await Promise.all([decide(joelCase.id, body, { key }), decide(joelCase.id, body, { key })]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a, b].filter((response) => response.headers['idempotent-replayed'] === 'true')).toHaveLength(1);
    const after = await stored(joelCase.id);
    expect(after.decisions).toBe(1);
    expect(after.history).toBe(joelCase.history.length + 1);
  });
});

// ===========================================================================
// Approver decisions cannot be changed or deleted through the API
// ===========================================================================

describe('credit-approval: approver decisions cannot be changed through the API', () => {
  it('the approval-decision endpoint has no update or delete verbs', async () => {
    const joelCase = await joelRecommended();
    await decide(joelCase.id, approve(joelCase.version));

    for (const method of ['put', 'patch', 'delete'] as const) {
      const response = await testApp.http()[method](v1(`/applications/${joelCase.id}/approval-decision`)).set(bearer(tokens.rina));
      expect([401, 403, 404, 405]).toContain(response.status);
    }
    expect((await stored(joelCase.id)).decisions).toBe(1);
  });
});
