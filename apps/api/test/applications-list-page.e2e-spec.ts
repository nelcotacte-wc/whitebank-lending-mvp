import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { API_V1_BASE_PATH } from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { v1 } from './support/api-paths';
import { resetApplications, SEED_AND_SIGN_IN_TIMEOUT_MS, signInEveryone, type StaffTokens } from './support/applications';
import { expectProblem, invalidFields } from './support/problem';
import { createTestApp, ownerConnection, resetAndSeed, type TestApp } from './support/test-app';
import { bearer } from './support/tokens';

/**
 * AIM-34 task 1.4: GET /api/v1/applications with `limit` and `cursor` (loan-applications and loan-booking specs).
 * More than 20 cases are needed and one open case is allowed per applicant and product, so cases are inserted as
 * the owner with a product code of their own. The rows of a "booked and paid" case are written with foreign-key
 * triggers off (a transaction-local setting of the owner), because building the whole offer chain for each one adds
 * nothing to what the list reads: a BOOKED case whose latest payout attempt succeeded.
 */
let testApp: TestApp;
let tokens: StaffTokens;
let sequence = 0;

const T0 = Date.parse('2026-11-01T00:00:00.000Z');
const NEXT_LINK = /^<([^>]+)>; rel="next"$/;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  tokens = await signInEveryone(testApp);
}, SEED_AND_SIGN_IN_TIMEOUT_MS);

afterAll(async () => {
  await testApp.app.close();
});

beforeEach(async () => {
  await resetApplications(testApp);
  sequence = 0;
});

async function owner() {
  return ownerConnection(testApp.app);
}

async function insertCase(status: string, createdAt?: string, tenantId: string = SEED_IDS.tenant, applicantId: string = SEED_IDS.applicants.mariaSantos): Promise<string> {
  sequence += 1;
  const id = randomUUID();
  await (await owner()).query(
    `INSERT INTO applications (id, tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id, amount, tenor_months,
       declared_monthly_income, verified_monthly_income, status, submission_key, submission_fingerprint, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 50000, 12, 50000, 50000, $8, $9, 'fp', $10, $11::timestamptz)`,
    [
      id,
      tenantId,
      applicantId,
      SEED_IDS.personalLoanV1,
      `T${sequence}`,
      SEED_IDS.ruleSetV1,
      SEED_IDS.scorecardV1,
      status,
      randomUUID(),
      SEED_IDS.staff.paoloTan,
      createdAt ?? new Date(T0 + sequence * 1000).toISOString(),
    ],
  );
  return id;
}

async function insertCases(count: number, status = 'DECLINED'): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    ids.push(await insertCase(status));
  }
  return ids;
}

/** A BOOKED case whose latest payout attempt succeeded: not a booking exception. */
async function insertPaidBookedCase(): Promise<string> {
  const id = await insertCase('BOOKED');
  await (await owner()).transaction(async (manager) => {
    await manager.query('SET LOCAL session_replication_role = replica');
    const bookingId = randomUUID();
    await manager.query(
      `INSERT INTO bookings (id, tenant_id, application_id, offer_id, maker_id, destination_account, booking_key, disbursement_key, idempotency_key, request_fingerprint, resulting_version)
       VALUES ($1, $2, $3, $4, $5, '1234567890', $6, $7, $8, 'fp', 1)`,
      [bookingId, SEED_IDS.tenant, id, randomUUID(), SEED_IDS.staff.marcoBautista, randomUUID(), randomUUID(), randomUUID()],
    );
    await manager.query(
      `INSERT INTO booking_attempts (id, tenant_id, booking_id, application_id, sequence, kind, triggered_by, request_kind, request_key, request_fingerprint,
         outcome, loan_account_number, processing_fee, net_amount, disbursement_reference, disbursed_amount, resulting_status, resulting_version)
       VALUES ($1, $2, $3, $4, 1, 'disburse', $5, 'check', $6, 'fp', 'succeeded', 'SIM-ACC-1', 1000, 49000, 'SIM-DISB-1', 49000, 'DISBURSED', 2)`,
      [randomUUID(), SEED_IDS.tenant, bookingId, id, SEED_IDS.staff.marcoBautista, randomUUID()],
    );
  });
  return id;
}

function list(token: string, query: Record<string, string | string[]> = {}): Promise<Response> {
  return Promise.resolve(testApp.http().get(v1('/applications')).query(query).set(bearer(token)));
}

function ids(response: Response): string[] {
  return (response.body as { id: string }[]).map((row) => row.id);
}

function nextTarget(response: Response): string | null {
  const header = response.headers['link'];
  if (header === undefined) {
    return null;
  }
  const match = NEXT_LINK.exec(header);
  if (!match?.[1]) {
    throw new Error(`Unexpected Link header: ${header}`);
  }
  return match[1];
}

/** Follows every Link target from the first request; returns the pages of ids and the Link values seen. */
async function followLinks(token: string, query: Record<string, string>): Promise<{ pages: string[][]; links: string[] }> {
  const pages: string[][] = [];
  const links: string[] = [];
  let response = await list(token, query);
  for (let guard = 0; guard < 100; guard += 1) {
    expect(response.status).toBe(200);
    pages.push(ids(response));
    const target = nextTarget(response);
    if (target === null) {
      return { pages, links };
    }
    links.push(target);
    response = await testApp.http().get(target).set(bearer(token));
  }
  throw new Error('The links never ended');
}

describe('loan-applications: the case list is read a page at a time', () => {
  it('First page: 20 of 25 newest first, with a Link whose cursor is the id of the 20th', async () => {
    await insertCases(25);
    const everything = ids(await list(tokens.paolo));

    const response = await list(tokens.paolo, { limit: '20' });

    expect(response.status).toBe(200);
    expect(ids(response)).toEqual(everything.slice(0, 20));
    expect(response.headers['link']).toBe(`<${API_V1_BASE_PATH}/applications?limit=20&cursor=${everything[19]}>; rel="next"`);
  });

  it('Next and last page: the 5 remaining cases and no Link', async () => {
    await insertCases(25);
    const everything = ids(await list(tokens.paolo));
    const first = await list(tokens.paolo, { limit: '20' });

    const last = await testApp.http().get(nextTarget(first) ?? '').set(bearer(tokens.paolo));

    expect(last.status).toBe(200);
    expect(ids(last)).toEqual(everything.slice(20));
    expect(last.headers['link']).toBeUndefined();
  });

  it('A last page that is exactly full has no Link', async () => {
    await insertCases(20);

    const response = await list(tokens.paolo, { limit: '20' });

    expect(ids(response)).toHaveLength(20);
    expect(response.headers['link']).toBeUndefined();
  });

  it('Neither input behaves as before: all 25 newest first, no Link', async () => {
    await insertCases(25);

    const response = await list(tokens.paolo);

    expect(response.status).toBe(200);
    expect(ids(response)).toHaveLength(25);
    expect(response.headers['link']).toBeUndefined();
    const times = (response.body as { createdAt: string }[]).map((row) => row.createdAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('keeps the body an array of the same summaries on a page', async () => {
    await insertCases(3);

    const [row] = (await list(tokens.paolo, { limit: '2' })).body as Record<string, unknown>[];

    expect(Object.keys(row ?? {}).sort()).toEqual(
      ['amount', 'applicantName', 'createdAt', 'customerReference', 'firstReason', 'grade', 'id', 'reference', 'status', 'tenorMonths'],
    );
  });

  it('Pages stay stable while cases arrive: nothing repeated, nothing skipped', async () => {
    await insertCases(25);
    const before = ids(await list(tokens.paolo));
    const first = await list(tokens.paolo, { limit: '20' });

    await insertCase('DECLINED', '2026-12-01T00:00:00.000000+00');
    const second = await testApp.http().get(nextTarget(first) ?? '').set(bearer(tokens.paolo));

    expect(ids(first)).toEqual(before.slice(0, 20));
    expect(ids(second)).toEqual(before.slice(20));
  });

  it('Cases created in the same millisecond are not skipped: every case once, in the order of an unpaged read', async () => {
    for (let index = 0; index < 8; index += 1) {
      await insertCase('DECLINED', '2026-11-15T00:00:00.123400+00');
    }
    for (let index = 1; index <= 8; index += 1) {
      await insertCase('DECLINED', `2026-11-15T00:00:00.1234${String(index).padStart(2, '0')}+00`);
    }
    await insertCases(9);
    const everything = ids(await list(tokens.paolo));

    const { pages } = await followLinks(tokens.paolo, { limit: '7' });

    expect(everything).toHaveLength(25);
    expect(pages.flat()).toEqual(everything);
  });

  it('A case that leaves the view between pages: the approver continues from its position', async () => {
    for (let index = 0; index < 9; index += 1) {
      await insertCase('RECOMMENDED');
    }
    const before = ids(await list(tokens.rina));
    const first = await list(tokens.rina, { limit: '4' });
    await (await owner()).query(`UPDATE applications SET status = 'OFFER_ACCEPTED', version = version + 1 WHERE id = $1`, [before[3]]);

    const second = await testApp.http().get(nextTarget(first) ?? '').set(bearer(tokens.rina));

    expect(second.status).toBe(200);
    expect(ids(second)).toEqual(before.slice(4, 8));
  });
});

describe('loan-applications: a page cursor and limit are checked', () => {
  it('Unknown cursor: 422 VALIDATION_FAILED naming cursor', async () => {
    const response = await list(tokens.paolo, { limit: '5', cursor: randomUUID() });

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toEqual(['cursor']);
  });

  it("Another tenant's case as cursor: the same 422 body shape as an unknown cursor, revealing nothing", async () => {
    const other = '00000000-0000-4000-8000-0000000000b2';
    const otherApplicant = '00000000-0000-4000-8000-0000000000b3';
    const connection = await owner();
    await connection.query(`INSERT INTO tenants (id, code, name) VALUES ($1, 'other-tenant', 'Other tenant')`, [other]);
    await connection.query(
      `INSERT INTO applicants (id, tenant_id, customer_ref, full_name, date_of_birth, employment_type) VALUES ($1, $2, 'SYN-9999', 'Synthetic Other', '1990-01-01', 'employed')`,
      [otherApplicant, other],
    );
    const foreign = await insertCase('DECLINED', undefined, other, otherApplicant);
    await insertCases(2);

    const refused = expectProblem(await list(tokens.paolo, { limit: '5', cursor: foreign }), 422, 'VALIDATION_FAILED');
    const unknown = expectProblem(await list(tokens.paolo, { limit: '5', cursor: randomUUID() }), 422, 'VALIDATION_FAILED');

    expect(invalidFields(refused)).toEqual(['cursor']);
    expect({ ...refused, instance: '', requestId: '' }).toEqual({ ...unknown, instance: '', requestId: '' });
    expect(JSON.stringify(refused)).not.toContain(foreign);
  });

  it('Malformed cursor: 422 VALIDATION_FAILED naming cursor', async () => {
    const response = await list(tokens.paolo, { cursor: 'not-an-id' });

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toEqual(['cursor']);
  });

  it('Repeated cursor: 422 VALIDATION_FAILED naming cursor', async () => {
    const [one] = await insertCases(1);
    const response = await testApp
      .http()
      .get(`${v1('/applications')}?cursor=${one}&cursor=${one}`)
      .set(bearer(tokens.paolo));

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toEqual(['cursor']);
  });

  it.each(['0', '101', 'many', '', '1.5', '0x14', '1e1', ' 20 '])('Limit out of range: "%s" is 422 VALIDATION_FAILED naming limit', async (limit) => {
    const response = await list(tokens.paolo, { limit });

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toEqual(['limit']);
  });

  it('accepts the limits 1 and 100', async () => {
    await insertCases(2);

    expect((await list(tokens.paolo, { limit: '1' })).status).toBe(200);
    expect((await list(tokens.paolo, { limit: '100' })).status).toBe(200);
  });

  it("A cursor outside the caller's view still continues the list, returning none of that case's fields", async () => {
    const older = await insertCase('RECOMMENDED');
    const outside = await insertCase('SUBMITTED');
    await insertCase('RECOMMENDED');

    const response = await list(tokens.rina, { limit: '10', cursor: outside });

    expect(response.status).toBe(200);
    expect(ids(response)).toEqual([older]);
    expect(JSON.stringify(response.body)).not.toContain(outside);
  });

  it('Tenant administrator still cannot list: 403 ROLE_NOT_ALLOWED for any limit or cursor', async () => {
    const [one] = await insertCases(1);

    expectProblem(await list(tokens.leo, { limit: '5' }), 403, 'ROLE_NOT_ALLOWED');
    expectProblem(await list(tokens.leo, { limit: '5', cursor: one ?? '' }), 403, 'ROLE_NOT_ALLOWED');
    expectProblem(await list(tokens.leo, { limit: '5', cursor: randomUUID() }), 403, 'ROLE_NOT_ALLOWED');
  });

  it('a request without a session is 401', async () => {
    const response = await testApp.http().get(v1('/applications')).query({ limit: '5' });

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
  });
});

describe('loan-booking: the booking exceptions list pages the same way', () => {
  it('Exceptions in pages: 30 failures give 20 with a Link carrying the view, then 10 with none', async () => {
    await insertCases(30, 'BOOKING_FAILED');

    const first = await list(tokens.marco, { view: 'booking-exceptions', limit: '20' });
    const second = await testApp.http().get(nextTarget(first) ?? '').set(bearer(tokens.marco));

    expect(ids(first)).toHaveLength(20);
    expect(first.headers['link']).toMatch(/&view=booking-exceptions>; rel="next"$/);
    expect(ids(second)).toHaveLength(10);
    expect(second.headers['link']).toBeUndefined();
    expect((first.body as { bookingException: unknown }[])[0]).toHaveProperty('bookingException');
  });

  it('A short page that still has a next page: following the Links returns every exception once', async () => {
    const oldest = await insertCase('BOOKING_FAILED');
    for (let index = 0; index < 3; index += 1) {
      await insertPaidBookedCase();
    }
    const middle = await insertCase('BOOKED');
    for (let index = 0; index < 3; index += 1) {
      await insertPaidBookedCase();
    }
    const newest = await insertCase('BOOKING_FAILED');

    const { pages } = await followLinks(tokens.marco, { view: 'booking-exceptions', limit: '2' });

    expect(pages.flat()).toEqual([newest, middle, oldest]);
  });

  it('An empty page that still has a next page: 500 paid cases scanned, an older failure remains', async () => {
    const older = await insertCase('BOOKING_FAILED', '2026-10-01T00:00:00.000000+00');
    const connection = await owner();
    // 500 paid BOOKED cases in one statement each would be slow; write them in bulk, as the owner, with triggers off.
    await connection.transaction(async (manager) => {
      await manager.query('SET LOCAL session_replication_role = replica');
      await manager.query(
        `INSERT INTO applications (id, tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id, amount, tenor_months,
           declared_monthly_income, verified_monthly_income, status, submission_key, submission_fingerprint, created_by, created_at)
         SELECT gen_random_uuid(), $1, $2, $3, 'P' || n, $4, $5, 50000, 12, 50000, 50000, 'BOOKED', gen_random_uuid(), 'fp', $6,
                '2026-11-01T00:00:00Z'::timestamptz + n * interval '1 second'
         FROM generate_series(1, 500) AS n`,
        [SEED_IDS.tenant, SEED_IDS.applicants.mariaSantos, SEED_IDS.personalLoanV1, SEED_IDS.ruleSetV1, SEED_IDS.scorecardV1, SEED_IDS.staff.paoloTan],
      );
      const rows: { id: string }[] = await manager.query(`SELECT id FROM applications WHERE product_code LIKE 'P%'`);
      for (const row of rows) {
        const bookingId = randomUUID();
        await manager.query(
          `INSERT INTO bookings (id, tenant_id, application_id, offer_id, maker_id, destination_account, booking_key, disbursement_key, idempotency_key, request_fingerprint, resulting_version)
           VALUES ($1, $2, $3, $4, $5, '1234567890', $6, $7, $8, 'fp', 1)`,
          [bookingId, SEED_IDS.tenant, row.id, randomUUID(), SEED_IDS.staff.marcoBautista, randomUUID(), randomUUID(), randomUUID()],
        );
        await manager.query(
          `INSERT INTO booking_attempts (id, tenant_id, booking_id, application_id, sequence, kind, triggered_by, request_kind, request_key, request_fingerprint,
             outcome, loan_account_number, processing_fee, net_amount, disbursement_reference, disbursed_amount, resulting_status, resulting_version)
           VALUES ($1, $2, $3, $4, 1, 'disburse', $5, 'check', $6, 'fp', 'succeeded', 'SIM-ACC-1', 1000, 49000, 'SIM-DISB-1', 49000, 'DISBURSED', 2)`,
          [randomUUID(), SEED_IDS.tenant, bookingId, row.id, SEED_IDS.staff.marcoBautista, randomUUID()],
        );
      }
    });

    const first = await list(tokens.marco, { view: 'booking-exceptions', limit: '5' });
    const second = await testApp.http().get(nextTarget(first) ?? '').set(bearer(tokens.marco));

    expect(first.status).toBe(200);
    expect(first.body).toEqual([]);
    expect(first.headers['link']).toMatch(/rel="next"$/);
    expect(ids(second)).toEqual([older]);
    expect(second.headers['link']).toBeUndefined();
  }, 60_000);

  it('Approver and administrator: the approver gets an empty list with no Link, the administrator 403', async () => {
    await insertCases(3, 'BOOKING_FAILED');

    const approver = await list(tokens.rina, { view: 'booking-exceptions', limit: '20' });
    const admin = await list(tokens.leo, { view: 'booking-exceptions', limit: '20' });

    expect(approver.status).toBe(200);
    expect(approver.body).toEqual([]);
    expect(approver.headers['link']).toBeUndefined();
    expectProblem(admin, 403, 'ROLE_NOT_ALLOWED');
  });

  it('the supervisor pages the exceptions as loan operations does', async () => {
    await insertCases(4, 'BOOKING_FAILED');

    const { pages } = await followLinks(tokens.ella, { view: 'booking-exceptions', limit: '3' });

    expect(pages.map((page) => page.length)).toEqual([3, 1]);
  });

  it('checks the cursor on the exceptions view too', async () => {
    const response = await list(tokens.marco, { view: 'booking-exceptions', limit: '5', cursor: randomUUID() });

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toEqual(['cursor']);
  });
});
