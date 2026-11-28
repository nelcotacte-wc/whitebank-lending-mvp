import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { ConsentType } from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { v1 } from './api-paths';
import { bearer } from './tokens';
import { ownerConnection, signIn, STAFF, type TestApp } from './test-app';

/**
 * Hook timeout for setup that re-seeds staff and then signs every seeded user in: twelve bcrypt
 * operations at cost 12 (ADR-002). A slow CI runner, shared with the base package's database tests,
 * took more than the 30 s default. Only the setup hook gets this; tests keep the default.
 */
export const SEED_AND_SIGN_IN_TIMEOUT_MS = 120_000;

export const ALL_CONSENTS: readonly ConsentType[] = [
  ConsentType.CreditBureauCheck,
  ConsentType.DataProcessing,
  ConsentType.TermsAndConditions,
];

export interface PersonaInput {
  readonly name: string;
  readonly applicantId: string;
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declaredMonthlyIncome: string;
  readonly verifiedMonthlyIncome: string;
}

/** The inputs of the automated-decision spec's "Outcome for each seeded applicant" table. */
export const PERSONAS = {
  maria: persona('Maria Santos', SEED_IDS.applicants.mariaSantos, '150000.00', 24, '85000.00', '85000.00'),
  joel: persona('Joel Reyes', SEED_IDS.applicants.joelReyes, '200000.00', 24, '40000.00', '40000.00'),
  ramon: persona('Ramon Cruz', SEED_IDS.applicants.ramonCruz, '100000.00', 12, '70000.00', '70000.00'),
  liza: persona('Liza Navarro', SEED_IDS.applicants.lizaNavarro, '180000.00', 24, '60000.00', '50000.00'),
  nico: persona('Nico Villareal', SEED_IDS.applicants.nicoVillareal, '150000.00', 24, '50000.00', '50000.00'),
  rafael: persona('Rafael Gomez', SEED_IDS.applicants.rafaelGomez, '500000.00', 36, '120000.00', '120000.00'),
} as const;

function persona(
  name: string,
  applicantId: string,
  amount: string,
  tenorMonths: number,
  declaredMonthlyIncome: string,
  verifiedMonthlyIncome: string,
): PersonaInput {
  return { name, applicantId, amount, tenorMonths, declaredMonthlyIncome, verifiedMonthlyIncome };
}

/** The request body for one persona, with every field the endpoint takes. Overrides replace fields. */
export function bodyFor(input: PersonaInput, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    applicantId: input.applicantId,
    amount: input.amount,
    tenorMonths: input.tenorMonths,
    declaredMonthlyIncome: input.declaredMonthlyIncome,
    verifiedMonthlyIncome: input.verifiedMonthlyIncome,
    consents: [...ALL_CONSENTS],
    ...overrides,
  };
}

/** The same body with the named fields removed. */
export function bodyWithout(input: PersonaInput, ...fields: string[]): Record<string, unknown> {
  const body = bodyFor(input);
  for (const field of fields) {
    delete body[field];
  }
  return body;
}

export function submit(
  testApp: TestApp,
  token: string,
  body: Record<string, unknown>,
  key: string | null = randomUUID(),
): Promise<Response> {
  const call = testApp.http().post(v1('/applications')).set(bearer(token));
  // null means "send no Idempotency-Key header" (undefined would take the default and send a fresh key).
  return Promise.resolve(key === null ? call.send(body) : call.set('Idempotency-Key', key).send(body));
}

export interface StaffTokens {
  readonly paolo: string;
  readonly rina: string;
  readonly ben: string;
  readonly marco: string;
  readonly ella: string;
  readonly leo: string;
}

/** One session per seeded user. The clock moves between sign-ins so the sign-in limits never interfere. */
export async function signInEveryone(testApp: TestApp): Promise<StaffTokens> {
  const tokens: Record<string, string> = {};
  for (const [key, user] of Object.entries(STAFF)) {
    testApp.clock.advanceSeconds(61);
    tokens[key] = (await signIn(testApp, user.email, user.console)).accessToken;
  }
  return tokens as unknown as StaffTokens;
}

/** Removes every application and what hangs off it (consents, history, decisions), as the owner login. */
export async function resetApplications(testApp: TestApp): Promise<void> {
  await (await ownerConnection(testApp.app)).query('TRUNCATE applications CASCADE');
}

export async function countRows(testApp: TestApp, table: 'applications' | 'application_consents' | 'case_events' | 'decision_records'): Promise<number> {
  const rows: { n: number }[] = await (await ownerConnection(testApp.app)).query(`SELECT count(*)::int AS n FROM ${table}`);
  return rows[0]?.n ?? -1;
}

export async function queryRows<T>(testApp: TestApp, sql: string, parameters: unknown[] = []): Promise<T[]> {
  return (await ownerConnection(testApp.app)).query(sql, parameters);
}
