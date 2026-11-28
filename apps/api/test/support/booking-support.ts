import { randomUUID } from 'node:crypto';
import { type ApplicationDetail, type CaseResponse } from '@whitebank-lending-mvp/core';
import type { DataSource, QueryRunner } from 'typeorm';
import type { Response } from 'supertest';
import { apiPath } from './api-paths';
import { PERSONAS, type PersonaInput, bodyFor } from './applications';
import { createSecondOperationsUsers, FIXTURE_STAFF } from './staff-fixtures';
import { ownerConnection, signIn, STAFF, type TestApp } from './test-app';
import { bearer } from './tokens';

/**
 * Helpers for the booking e2e tests (AIM-7, AIM-8). Every path is built with apiPath(), so a change of
 * the API prefix (AIM-25) changes api-paths.ts and no test. Set-up drives the real HTTP API through
 * the simulated core banking and e-signature services; only a state the API cannot reach yet is
 * forced, as the owner login, and each use says so.
 */

const { maria, joel } = PERSONAS;

export type BookingTokens = Record<'paolo' | 'rina' | 'ben' | 'marco' | 'ella' | 'leo' | 'nina' | 'lito', string>;

/** Seeded users and the two test-only operations users (Nina Cruz, Lito Ramos), each with a session. */
export async function signInEveryoneWithFixtures(testApp: TestApp): Promise<BookingTokens> {
  await createSecondOperationsUsers(testApp);
  const tokens: Record<string, string> = {};
  const users = { ...STAFF, nina: FIXTURE_STAFF.nina, lito: FIXTURE_STAFF.lito };
  for (const [key, user] of Object.entries(users)) {
    testApp.clock.advanceSeconds(61);
    tokens[key] = (await signIn(testApp, user.email, user.console)).accessToken;
  }
  return tokens as BookingTokens;
}

// ---------------------------------------------------------------------------
// Journeys to OFFER_ACCEPTED, through the HTTP API
// ---------------------------------------------------------------------------

function mustBe(response: Response, status: number, what: string): Response {
  if (response.status !== status) {
    throw new Error(`Set-up ${what} failed with ${response.status}: ${JSON.stringify(response.body).slice(0, 300)}`);
  }
  return response;
}

export async function readCase(testApp: TestApp, token: string, id: string): Promise<ApplicationDetail> {
  const response = await testApp.http().get(apiPath(`/applications/${id}`)).set(bearer(token));
  mustBe(response, 200, 'case read');
  return response.body as ApplicationDetail;
}

async function submitApplication(testApp: TestApp, token: string, persona: PersonaInput): Promise<ApplicationDetail> {
  const response = await testApp
    .http()
    .post(apiPath('/applications'))
    .set(bearer(token))
    .set('Idempotency-Key', randomUUID())
    .send(bodyFor(persona));
  mustBe(response, 201, 'application submit');
  return response.body as ApplicationDetail;
}

async function offerAndAccept(testApp: TestApp, tokens: BookingTokens, id: string): Promise<ApplicationDetail> {
  mustBe(await testApp.http().post(apiPath(`/applications/${id}/offer`)).set(bearer(tokens.paolo)), 201, 'offer');
  const prepared = await readCase(testApp, tokens.paolo, id);
  const accepted = await testApp
    .http()
    .post(apiPath(`/applications/${id}/offer-acceptance`))
    .set(bearer(tokens.paolo))
    .set('Idempotency-Key', randomUUID())
    .send({ version: prepared.version, borrowerAccepted: true });
  mustBe(accepted, 200, 'acceptance');
  const detail = (accepted.body as CaseResponse).case;
  if (detail.status !== 'OFFER_ACCEPTED') {
    throw new Error(`Set-up acceptance left the case ${detail.status}`);
  }
  return detail;
}

/** F1: Maria Santos, auto-approved, offer prepared and accepted. OFFER_ACCEPTED at version 4. */
export async function mariaOfferAccepted(testApp: TestApp, tokens: BookingTokens): Promise<ApplicationDetail> {
  const created = await submitApplication(testApp, tokens.paolo, maria);
  if (created.status !== 'AUTO_APPROVED') {
    throw new Error(`Maria Santos was ${created.status}, not AUTO_APPROVED`);
  }
  return offerAndAccept(testApp, tokens, created.id);
}

/** F2: Joel Reyes, referred, counter-offered 120000.00 over 36 months, approved, offer prepared and accepted. OFFER_ACCEPTED at version 6. */
export async function joelOfferAccepted(testApp: TestApp, tokens: BookingTokens): Promise<ApplicationDetail> {
  const referred = await submitApplication(testApp, tokens.paolo, joel);
  if (referred.status !== 'REFERRED') {
    throw new Error(`Joel Reyes was ${referred.status}, not REFERRED`);
  }
  const recommended = await testApp
    .http()
    .post(apiPath(`/applications/${referred.id}/recommendation`))
    .set(bearer(tokens.paolo))
    .set('Idempotency-Key', randomUUID())
    .send({
      version: referred.version,
      decision: 'counter_offer',
      amount: '120000.00',
      tenorMonths: 36,
      reasonCode: 'RVW_AFFORDABILITY',
      note: 'Lower instalment fits his take-home pay.',
    });
  mustBe(recommended, 200, 'recommendation');
  const approved = await testApp
    .http()
    .post(apiPath(`/applications/${referred.id}/approval-decision`))
    .set(bearer(tokens.rina))
    .set('Idempotency-Key', randomUUID())
    .send({ version: (recommended.body as CaseResponse).case.version, decision: 'approve' });
  mustBe(approved, 200, 'approval');
  return offerAndAccept(testApp, tokens, referred.id);
}

/**
 * Any referred applicant (Liza Navarro, Nico Villareal, Rafael Gomez) counter-offered `amount` over `tenorMonths`, approved, offer
 * prepared and accepted: OFFER_ACCEPTED at version 6. For the Scenarios that need "another case" next to Maria Santos and Joel Reyes.
 */
export async function referredOfferAccepted(
  testApp: TestApp,
  tokens: BookingTokens,
  persona: PersonaInput,
  counter: { readonly amount: string; readonly tenorMonths: number } = { amount: '120000.00', tenorMonths: 36 },
): Promise<ApplicationDetail> {
  const referred = await submitApplication(testApp, tokens.paolo, persona);
  if (referred.status !== 'REFERRED') {
    throw new Error(`${persona.name} was ${referred.status}, not REFERRED`);
  }
  const recommended = await testApp
    .http()
    .post(apiPath(`/applications/${referred.id}/recommendation`))
    .set(bearer(tokens.paolo))
    .set('Idempotency-Key', randomUUID())
    .send({
      version: referred.version,
      decision: 'counter_offer',
      amount: counter.amount,
      tenorMonths: counter.tenorMonths,
      reasonCode: 'RVW_AFFORDABILITY',
      note: 'Lower instalment fits the take-home pay.',
    });
  mustBe(recommended, 200, 'recommendation');
  const approved = await testApp
    .http()
    .post(apiPath(`/applications/${referred.id}/approval-decision`))
    .set(bearer(tokens.rina))
    .set('Idempotency-Key', randomUUID())
    .send({ version: (recommended.body as CaseResponse).case.version, decision: 'approve' });
  mustBe(approved, 200, 'approval');
  return offerAndAccept(testApp, tokens, referred.id);
}

/** Maria Santos auto-approved, with no offer yet: a case in the wrong stage for a booking. AUTO_APPROVED at version 3. */
export async function mariaAutoApprovedOnly(testApp: TestApp, tokens: BookingTokens): Promise<ApplicationDetail> {
  return submitApplication(testApp, tokens.paolo, maria);
}

// ---------------------------------------------------------------------------
// The booking calls
// ---------------------------------------------------------------------------

export const DESTINATION_F1 = '100200300401';
export const DESTINATION_F2 = '100200300402';

/** POST /applications/:id/booking. The body is sent as given, so a test can leave a field out or send a wrong type; a null key sends no Idempotency-Key header. */
export function postBooking(testApp: TestApp, token: string, id: string, body: unknown, key: string | null = randomUUID()): Promise<Response> {
  const call = testApp.http().post(apiPath(`/applications/${id}/booking`)).set(bearer(token));
  return Promise.resolve(key === null ? call.send(body as object) : call.set('Idempotency-Key', key).send(body as object));
}

export const bookingBody = (version: number, destinationAccount: unknown = DESTINATION_F1): Record<string, unknown> => ({
  version,
  destinationAccount,
});

/** POST /applications/:id/booking/check. The body is sent as given; a null key sends no Idempotency-Key header. */
export function postCheck(testApp: TestApp, token: string, id: string, body: unknown, key: string | null = randomUUID()): Promise<Response> {
  const call = testApp.http().post(apiPath(`/applications/${id}/booking/check`)).set(bearer(token));
  return Promise.resolve(key === null ? call.send(body as object) : call.set('Idempotency-Key', key).send(body as object));
}

/** POST /applications/:id/booking/retry. The body is sent as given; a null key sends no Idempotency-Key header. */
export function postBookingRetry(testApp: TestApp, token: string, id: string, body: unknown, key: string | null = randomUUID()): Promise<Response> {
  const call = testApp.http().post(apiPath(`/applications/${id}/booking/retry`)).set(bearer(token));
  return Promise.resolve(key === null ? call.send(body as object) : call.set('Idempotency-Key', key).send(body as object));
}

/** POST /applications/:id/disbursement/retry. The body is sent as given; a null key sends no Idempotency-Key header. */
export function postPayoutRetry(testApp: TestApp, token: string, id: string, body: unknown, key: string | null = randomUUID()): Promise<Response> {
  const call = testApp.http().post(apiPath(`/applications/${id}/disbursement/retry`)).set(bearer(token));
  return Promise.resolve(key === null ? call.send(body as object) : call.set('Idempotency-Key', key).send(body as object));
}

/**
 * GET /applications?view=booking-exceptions, built with apiPath(). The rows are `ApplicationSummary` plus
 * `bookingException` (kind, label, cause); a test reads them through `exceptionOf`.
 */
export function listBookingExceptions(testApp: TestApp, token: string): Promise<Response> {
  return Promise.resolve(testApp.http().get(`${apiPath('/applications')}?view=booking-exceptions`).set(bearer(token)));
}

/** The rows of a list response, which is a bare array. */
export function listRows(response: Response): Record<string, unknown>[] {
  if (response.status !== 200 || !Array.isArray(response.body)) {
    throw new Error(`Expected a 200 list, got ${response.status}: ${JSON.stringify(response.body).slice(0, 300)}`);
  }
  return response.body as Record<string, unknown>[];
}

/** The row for one case, or undefined. */
export function rowFor(rows: readonly Record<string, unknown>[], id: string): Record<string, unknown> | undefined {
  return rows.find((row) => row.id === id);
}

/** Why a row is listed: its label (the words of the case page) and the text of its cause, null when there is none. */
export function exceptionOf(row: Record<string, unknown> | undefined): { label: string; cause: string | null; kind: string } | undefined {
  const exception = row?.bookingException as { kind: string; label: string; cause: { text: string } | null } | undefined;
  return exception === undefined ? undefined : { kind: exception.kind, label: exception.label, cause: exception.cause?.text ?? null };
}

/** The body of a check (and of the retries): the case version the page was rendered from. */
export const checkBody = (version: number): Record<string, unknown> => ({ version });

// ---------------------------------------------------------------------------
// What is stored, read as the owner
// ---------------------------------------------------------------------------

export interface StoredCase {
  readonly status: string;
  readonly version: number;
  readonly history: number;
  readonly bookings: number;
}

export async function storedCase(testApp: TestApp, id: string): Promise<StoredCase> {
  const owner = await ownerConnection(testApp.app);
  const [app]: { status: string; version: number }[] = await owner.query('SELECT status, version FROM applications WHERE id = $1', [id]);
  const count = async (table: 'case_events' | 'bookings'): Promise<number> => {
    const [row]: { n: number }[] = await owner.query(`SELECT count(*)::int AS n FROM ${table} WHERE application_id = $1`, [id]);
    return row?.n ?? -1;
  };
  return {
    status: app?.status ?? 'MISSING',
    version: Number(app?.version),
    history: await count('case_events'),
    bookings: await count('bookings'),
  };
}

export interface StoredBooking {
  readonly id: string;
  readonly maker_id: string;
  readonly destination_account: string;
  readonly booking_key: string;
  readonly disbursement_key: string;
  readonly idempotency_key: string;
  readonly resulting_version: number;
}

export async function storedBookings(testApp: TestApp, id: string): Promise<StoredBooking[]> {
  return (await ownerConnection(testApp.app)).query(
    'SELECT id, maker_id, destination_account, booking_key, disbursement_key, idempotency_key, resulting_version FROM bookings WHERE application_id = $1 ORDER BY created_at',
    [id],
  );
}

/** Row counts of every table of the simulated core, so "the core received no request" is a before/after comparison. */
export async function coreSimRows(testApp: TestApp): Promise<unknown[]> {
  const owner = await ownerConnection(testApp.app);
  const tables = ['loan_accounts', 'schedule_lines', 'disbursements', 'processed_keys'];
  return Promise.all(
    tables.map(async (table) => {
      const rows: { n: number }[] = await owner.query(`SELECT count(*)::int AS n FROM core_sim.${table}`);
      return rows[0];
    }),
  );
}

/** Forces a case to a status and version as the owner, for a state the API cannot reach yet. */
export async function forceStatus(testApp: TestApp, id: string, status: string, version: number): Promise<void> {
  await (await ownerConnection(testApp.app)).query('UPDATE applications SET status = $1, version = $2 WHERE id = $3', [status, version, id]);
}

// ---------------------------------------------------------------------------
// A barrier for "at the same time" Scenarios
// ---------------------------------------------------------------------------

/**
 * Holds a row lock on the application as the owner, so every request's write (the booking insert's
 * foreign-key check, and the move's UPDATE) parks on it after its own pre-check has passed. The test
 * starts its requests, calls `untilBlocked(n)`, then `release()`: the requests then race on the
 * transaction's guard rather than on the pre-check. The lock is rolled back if the test fails.
 */
export async function holdApplicationRow(owner: DataSource, applicationId: string): Promise<{
  readonly untilBlocked: (sessions: number, timeoutMs?: number) => Promise<string[]>;
  readonly release: () => Promise<void>;
}> {
  const runner: QueryRunner = owner.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  await runner.query('SELECT id FROM applications WHERE id = $1 FOR UPDATE', [applicationId]);
  let finished = false;
  const release = async (): Promise<void> => {
    if (finished) return;
    finished = true;
    try {
      await runner.commitTransaction();
    } catch {
      await runner.rollbackTransaction().catch(() => undefined);
    } finally {
      await runner.release();
    }
  };
  const untilBlocked = async (sessions: number, timeoutMs = 10_000): Promise<string[]> => {
    const giveUpAt = Date.now() + timeoutMs;
    let statements: string[] = [];
    while (Date.now() < giveUpAt) {
      const rows: { query: string }[] = await owner.query(
        `SELECT query FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`,
      );
      statements = rows.map((row) => row.query);
      if (statements.length >= sessions) return statements;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await release();
    throw new Error(`Fewer than ${sessions} requests parked on the row lock within ${timeoutMs} ms; saw: ${JSON.stringify(statements)}`);
  };
  return { untilBlocked, release };
}
