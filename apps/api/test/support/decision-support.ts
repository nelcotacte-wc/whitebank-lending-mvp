import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { type ApplicationDetail, ConsentType, type ReplayResult } from '@whitebank-lending-mvp/core';
import { v1 } from './api-paths';
import { bearer } from './tokens';
import { ownerConnection, type TestApp } from './test-app';

export const ALL_CONSENTS = [ConsentType.CreditBureauCheck, ConsentType.DataProcessing, ConsentType.TermsAndConditions];

export interface Applicant {
  readonly applicantId: string;
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declaredMonthlyIncome: string;
  readonly verifiedMonthlyIncome: string;
}

/** The inputs of each seeded applicant, from the outcome table of the automated-decision spec. */
export const PERSONAS = {
  maria: { applicantId: SEED_IDS.applicants.mariaSantos, amount: '150000.00', tenorMonths: 24, declaredMonthlyIncome: '85000.00', verifiedMonthlyIncome: '85000.00' },
  joel: { applicantId: SEED_IDS.applicants.joelReyes, amount: '200000.00', tenorMonths: 24, declaredMonthlyIncome: '40000.00', verifiedMonthlyIncome: '40000.00' },
  ramon: { applicantId: SEED_IDS.applicants.ramonCruz, amount: '100000.00', tenorMonths: 12, declaredMonthlyIncome: '70000.00', verifiedMonthlyIncome: '70000.00' },
  liza: { applicantId: SEED_IDS.applicants.lizaNavarro, amount: '180000.00', tenorMonths: 24, declaredMonthlyIncome: '60000.00', verifiedMonthlyIncome: '50000.00' },
  nico: { applicantId: SEED_IDS.applicants.nicoVillareal, amount: '150000.00', tenorMonths: 24, declaredMonthlyIncome: '50000.00', verifiedMonthlyIncome: '50000.00' },
  rafael: { applicantId: SEED_IDS.applicants.rafaelGomez, amount: '500000.00', tenorMonths: 36, declaredMonthlyIncome: '120000.00', verifiedMonthlyIncome: '120000.00' },
} as const satisfies Record<string, Applicant>;

/** Submits one application as the loan officer and returns the raw response. */
export function submitRaw(testApp: TestApp, token: string, applicant: Applicant, key: string = randomUUID()) {
  return testApp
    .http()
    .post(v1('/applications'))
    .set(bearer(token))
    .set('Idempotency-Key', key)
    .send({ ...applicant, consents: ALL_CONSENTS });
}

/** Submits an application and expects 201, so a set-up failure reads clearly. */
export async function submit(testApp: TestApp, token: string, applicant: Applicant): Promise<ApplicationDetail> {
  const response = await submitRaw(testApp, token, applicant);
  if (response.status !== 201) {
    throw new Error(`Submit failed with ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return response.body as ApplicationDetail;
}

export async function readCase(testApp: TestApp, token: string, id: string): Promise<ApplicationDetail> {
  const response = await testApp.http().get(v1(`/applications/${id}`)).set(bearer(token));
  expect(response.status).toBe(200);
  return response.body as ApplicationDetail;
}

export async function replay(testApp: TestApp, token: string, id: string): Promise<ReplayResult> {
  const response = await testApp.http().get(v1(`/applications/${id}/decision-record/replay`)).set(bearer(token));
  expect(response.status).toBe(200);
  return response.body as ReplayResult;
}

/** Removes every application and everything hanging off it (consents, history, decision records), as the owner. */
export async function clearApplications(testApp: TestApp): Promise<void> {
  await (await ownerConnection(testApp.app)).query('TRUNCATE applications CASCADE');
}
