import { randomUUID } from 'node:crypto';
import type { ApplicationDetail, CaseResponse } from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { v1 } from './support/api-paths';
import { clearApplications, PERSONAS, readCase, submit } from './support/decision-support';
import { bearer } from './support/tokens';
import { createTestApp, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/**
 * Task 11.1: the F1 and F2 journeys to OFFER_ACCEPTED, through the HTTP API only, on the simulated core banking and
 * e-signature services. Each journey ends by reading the case as the loan officer and as loan operations, and checks
 * every history entry in order and the offer figures against the loan-offer spec.
 */
const { maria, joel } = PERSONAS;
const COUNTER_NOTE = 'Lower instalment fits his take-home pay.';

let testApp: TestApp;
const tokens = {} as Record<'paolo' | 'rina' | 'marco', string>;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  for (const key of ['paolo', 'rina', 'marco'] as const) {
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

function decide(id: string, body: Record<string, unknown>): Promise<Response> {
  return Promise.resolve(
    testApp.http().post(v1(`/applications/${id}/approval-decision`)).set(bearer(tokens.rina)).set('Idempotency-Key', randomUUID()).send(body),
  );
}

function prepareOffer(id: string): Promise<Response> {
  return Promise.resolve(testApp.http().post(v1(`/applications/${id}/offer`)).set(bearer(tokens.paolo)));
}

function recordAcceptance(id: string, version: number): Promise<Response> {
  return Promise.resolve(
    testApp
      .http()
      .post(v1(`/applications/${id}/offer-acceptance`))
      .set(bearer(tokens.paolo))
      .set('Idempotency-Key', randomUUID())
      .send({ version, borrowerAccepted: true }),
  );
}

const caseOf = (response: Response): ApplicationDetail => (response.body as CaseResponse).case;

/** Reads a history in the order it happened, and each entry as [from, to, actor kind, actor name, actor role]. */
function moves(detail: ApplicationDetail): { sequences: unknown[]; steps: unknown[][] } {
  const oldestFirst = [...detail.history].reverse();
  return {
    sequences: oldestFirst.map((entry) => entry.sequence),
    steps: oldestFirst.map((entry) => [entry.fromStatus, entry.toStatus, entry.actor.kind, entry.actor.displayName, entry.actor.roleLabel]),
  };
}

const SYSTEM = ['system', 'System (automated decision)', 'System'] as const;
const PAOLO = ['staff', STAFF.paolo.name, 'Loan officer'] as const;
const RINA = ['staff', STAFF.rina.name, 'Approver'] as const;

describe('F1 journey: an auto-approved case gets its offer and is accepted', () => {
  it('Maria Santos goes from AUTO_APPROVED to OFFER_ACCEPTED, with the core quote, the simulated e-signature and every history entry in order', async () => {
    // Maria Santos is submitted by Paolo Tan and auto-approved for what she asked.
    const approved = await submit(testApp, tokens.paolo, maria);
    expect(approved.status).toBe('AUTO_APPROVED');
    expect(approved.decision.grade).toBe('A');

    // Paolo prepares the offer from the simulated core's quote.
    const prepared = await prepareOffer(approved.id);
    expect(prepared.status).toBe(201);

    // The prepare answer is the offer, whichever wrapper the API gives it; the case read afterwards carries it too.
    const afterPrepare = await readCase(testApp, tokens.paolo, approved.id);
    expect(afterPrepare.status).toBe('AUTO_APPROVED');
    expect(afterPrepare.acceptance).toBeNull();

    // Paolo records the borrower's acceptance.
    const accepted = await recordAcceptance(approved.id, afterPrepare.version);
    expect(accepted.status).toBe(200);
    expect(caseOf(accepted).status).toBe('OFFER_ACCEPTED');

    // Marco Bautista, in loan operations, reads the case with its offer and acceptance.
    const seen = await readCase(testApp, tokens.marco, approved.id);
    expect(seen.status).toBe('OFFER_ACCEPTED');
    expect(seen.offer).toEqual(afterPrepare.offer);
    expect(seen.acceptance).toEqual(caseOf(accepted).acceptance);

    // Read as the loan officer, the offer has the spec's F1 figures.
    const detail = await readCase(testApp, tokens.paolo, approved.id);
    expect(detail.status).toBe('OFFER_ACCEPTED');
    expect(detail.offer).toMatchObject({
      amount: '150000.00',
      tenorMonths: 24,
      grade: 'A',
      monthlyAddOnRatePercent: '1.2000',
      interest: '43200.00',
      totalOfPayments: '193200.00',
      processingFee: '3000.00',
      instalmentCount: 24,
      regularInstalment: '8050.00',
      finalInstalment: '8050.00',
      quoteProvider: 'Simulated core banking',
      simulated: true,
    });
    expect(detail.offer?.quoteReference).toMatch(/^SIM-QT-/);
    expect(detail.offer?.schedule).toHaveLength(24);
    expect(detail.offer?.schedule.every((line) => line.instalment === '8050.00')).toBe(true);

    // The acceptance names the borrower and the recorder, and the signature is labelled simulated.
    expect(detail.acceptance).toMatchObject({
      offerId: detail.offer?.id,
      acceptedByName: 'Maria Santos',
      recordedBy: { displayName: STAFF.paolo.name, roleLabel: 'Loan officer' },
      signatureProvider: 'Simulated e-signature',
      simulated: true,
    });
    expect(detail.acceptance?.signatureReference).toMatch(/^SIM-ES-/);

    // The history holds every move, oldest first, and preparing the offer added none.
    const { sequences, steps } = moves(detail);
    expect(sequences).toEqual([1, 2, 3, 4]);
    expect(steps).toEqual([
      [null, 'DRAFT', ...PAOLO],
      ['DRAFT', 'SUBMITTED', ...PAOLO],
      ['SUBMITTED', 'AUTO_APPROVED', ...SYSTEM],
      ['AUTO_APPROVED', 'OFFER_ACCEPTED', ...PAOLO],
    ]);
    expect(detail.history[0]?.reason).toContain(detail.acceptance?.signatureReference);
  });
});

describe('F2 journey: a referred case is counter-offered, approved, offered and accepted', () => {
  it('Joel Reyes goes from REFERRED to OFFER_ACCEPTED, with the core quote, the simulated e-signature and every history entry in order', async () => {
    // Joel Reyes is submitted by Paolo Tan and referred.
    const referred = await submit(testApp, tokens.paolo, joel);
    expect(referred.status).toBe('REFERRED');

    // Paolo counter-offers 120000.00 over 36 months with a reason and a note.
    const counter = await recommend(referred.id, {
      version: referred.version,
      decision: 'counter_offer',
      amount: '120000.00',
      tenorMonths: 36,
      reasonCode: 'RVW_AFFORDABILITY',
      note: COUNTER_NOTE,
    });
    expect(counter.status).toBe(200);
    expect(caseOf(counter).status).toBe('RECOMMENDED');

    // Rina Aquino approves it.
    const approved = await decide(referred.id, { version: caseOf(counter).version, decision: 'approve' });
    expect(approved.status).toBe(200);
    expect(caseOf(approved).status).toBe('APPROVED');

    // Paolo prepares the offer for the approved counter-offer.
    const prepared = await prepareOffer(referred.id);
    expect(prepared.status).toBe(201);
    const afterPrepare = await readCase(testApp, tokens.paolo, referred.id);
    expect(afterPrepare.status).toBe('APPROVED');
    expect(afterPrepare.acceptance).toBeNull();

    // Paolo records Joel Reyes's acceptance.
    const accepted = await recordAcceptance(referred.id, afterPrepare.version);
    expect(accepted.status).toBe(200);
    expect(caseOf(accepted).status).toBe('OFFER_ACCEPTED');

    // Read as the loan officer, the offer has the spec's F2 figures.
    const detail = await readCase(testApp, tokens.paolo, referred.id);
    expect(detail.status).toBe('OFFER_ACCEPTED');
    expect(detail.offer).toMatchObject({
      amount: '120000.00',
      tenorMonths: 36,
      grade: 'C',
      monthlyAddOnRatePercent: '1.6000',
      interest: '69120.00',
      totalOfPayments: '189120.00',
      processingFee: '2400.00',
      instalmentCount: 36,
      regularInstalment: '5253.33',
      finalInstalment: '5253.45',
      quoteProvider: 'Simulated core banking',
      simulated: true,
    });
    expect(detail.offer?.quoteReference).toMatch(/^SIM-QT-/);
    const schedule = detail.offer?.schedule ?? [];
    expect(schedule).toHaveLength(36);
    expect(schedule.slice(0, 35).every((line) => line.instalment === '5253.33')).toBe(true);
    expect(schedule[35]?.instalment).toBe('5253.45');

    // The acceptance refers to that offer.
    expect(detail.acceptance).toMatchObject({
      offerId: detail.offer?.id,
      acceptedByName: 'Joel Reyes',
      recordedBy: { displayName: STAFF.paolo.name, roleLabel: 'Loan officer' },
      signatureProvider: 'Simulated e-signature',
      simulated: true,
    });
    expect(detail.acceptance?.signatureReference).toMatch(/^SIM-ES-/);

    // The history holds every move, oldest first, and preparing the offer added none.
    const { sequences, steps } = moves(detail);
    expect(sequences).toEqual([1, 2, 3, 4, 5, 6]);
    expect(steps).toEqual([
      [null, 'DRAFT', ...PAOLO],
      ['DRAFT', 'SUBMITTED', ...PAOLO],
      ['SUBMITTED', 'REFERRED', ...SYSTEM],
      ['REFERRED', 'RECOMMENDED', ...PAOLO],
      ['RECOMMENDED', 'APPROVED', ...RINA],
      ['APPROVED', 'OFFER_ACCEPTED', ...PAOLO],
    ]);
    const oldestFirst = [...detail.history].reverse();
    expect(oldestFirst[3]?.reason).toContain(COUNTER_NOTE);
    expect(oldestFirst[5]?.reason).toContain(detail.acceptance?.signatureReference);
  });
});
