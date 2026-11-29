import { ApplicationStatus, Role, toDecimal } from '@whitebank-lending-mvp/core';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import {
  toCaseActions,
  toCurrentDecisionView,
  toDecisionRecordSummaryView,
  toDecisionView,
  toDetail,
  toSummary,
  UNKNOWN_STAFF_NAME,
} from './application-read.mapper';
import type { Application } from './application.entity';

// AIM-27: a case holds a line of decision records. `decision` stays the automated
// one, `currentDecision` is the newest (decision-recheck: "The case data shows
// every decision record and its labels", "The case list shows the current decision").

const NO_OFFER = { offerPrepared: false, hasTermsToOffer: true } as const;

const OUTAGE = { status: 'unavailable', cause: 'outage', simulated: true, provider: 'Simulated Credit Bureau', at: '2026-11-28T01:00:00.000Z' };
const BUREAU = {
  status: 'available',
  result: {
    simulated: true,
    provider: 'Simulated Credit Bureau',
    reference: 'SIM-CB-1',
    fileDepth: 'established',
    tradeLines: 6,
    creditHistoryYears: 8,
    existingDefault: false,
    recentMissedPayment: false,
    monthlyObligations: '5000.00',
    producedAt: '2026-11-29T02:00:00.000Z',
  },
};
const KYC = {
  status: 'available',
  result: {
    simulated: true,
    provider: 'Simulated KYC/AML Service',
    reference: 'SIM-KYC-1',
    identityVerified: true,
    sanctionsMatch: null,
    producedAt: '2026-11-28T01:00:00.000Z',
  },
};
const TERMS = { amount: '150000.00', tenorMonths: 24, note: null };

const automated = {
  id: 'rec-1',
  applicationId: 'a-1',
  kind: 'automated',
  sequence: 1,
  supersedesId: null,
  recheckedService: null,
  requestedByUserId: null,
  requestedByRole: null,
  outcome: 'REFERRED',
  score: null,
  grade: null,
  reasonCodes: ['REF_BUREAU_UNAVAILABLE'],
  engineVersion: 'engine-v1',
  inputs: { ageYears: 34, decisionDate: '2026-11-28' },
  serviceResults: { creditBureau: OUTAGE, kycAml: KYC },
  evaluation: {
    derived: {},
    rules: [],
    scoreBreakdown: null,
    reasons: [{ code: 'REF_BUREAU_UNAVAILABLE', params: { cause: 'outage' } }],
    recommendedTerms: null,
  },
  recordedAt: new Date('2026-11-28T01:00:00.000Z'),
} as unknown as DecisionRecord;

const recheck = {
  ...automated,
  id: 'rec-2',
  kind: 'recheck',
  sequence: 2,
  supersedesId: 'rec-1',
  recheckedService: 'credit_bureau',
  requestedByUserId: 'u-1',
  requestedByRole: Role.LoanOfficer,
  outcome: 'AUTO_APPROVED',
  score: 742,
  grade: 'A',
  reasonCodes: [],
  serviceResults: { creditBureau: BUREAU, kycAml: KYC },
  evaluation: { derived: {}, rules: [], scoreBreakdown: null, reasons: [], recommendedTerms: TERMS },
  recordedAt: new Date('2026-11-29T02:00:00.000Z'),
} as unknown as DecisionRecord;

const names = new Map([['u-1', 'Paolo Tan']]);
const product = { name: 'Personal loan', version: 1 };
const ruleSet = { version: 'v1' };
const scorecard = { version: 'v1' };

describe('toCurrentDecisionView', () => {
  it('for a case never re-checked, is the automated view plus its record fields, with no requester', () => {
    const current = toCurrentDecisionView(automated, product, ruleSet, scorecard, names);

    expect(current).toMatchObject({
      ...toDecisionView(automated, product, ruleSet, scorecard),
      id: 'rec-1',
      kind: 'automated',
      sequence: 1,
      supersedesId: null,
      recheckedService: null,
      requestedBy: null,
    });
  });

  it('for a re-check, names the record it follows, the service re-checked and who asked, with their role', () => {
    const current = toCurrentDecisionView(recheck, product, ruleSet, scorecard, names);

    expect(current).toMatchObject({
      id: 'rec-2',
      kind: 'recheck',
      sequence: 2,
      supersedesId: 'rec-1',
      recheckedService: 'credit_bureau',
      requestedBy: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      outcome: 'AUTO_APPROVED',
      score: 742,
      grade: 'A',
      recommendedTerms: TERMS,
      reasons: [],
      recordedAt: '2026-11-29T02:00:00.000Z',
    });
    expect(current.services.map((service) => [service.service, service.availability, service.simulated])).toEqual([
      ['credit_bureau', 'available', true],
      ['kyc_aml', 'available', true],
    ]);
  });

  it('does not invent a name for a requester it cannot find', () => {
    const current = toCurrentDecisionView({ ...recheck, requestedByUserId: 'u-9' }, product, ruleSet, scorecard, names);

    expect(current.requestedBy).toEqual({ displayName: UNKNOWN_STAFF_NAME, roleLabel: 'Loan officer' });
  });
});

describe('toDecisionRecordSummaryView', () => {
  it('summarises the automated record with its reason and each service result labelled simulated', () => {
    const summary = toDecisionRecordSummaryView(automated, names);

    expect(summary).toMatchObject({
      id: 'rec-1',
      kind: 'automated',
      sequence: 1,
      requestedBy: null,
      outcome: 'REFERRED',
      score: null,
      grade: null,
      recordedAt: '2026-11-28T01:00:00.000Z',
    });
    expect(summary.reasons).toEqual([
      { code: 'REF_BUREAU_UNAVAILABLE', text: 'Credit bureau unavailable (simulated outage): routed to manual review.' },
    ]);
    expect(summary.services).toMatchObject([
      { service: 'credit_bureau', simulated: true, availability: 'unavailable', cause: 'outage' },
      { service: 'kyc_aml', simulated: true, availability: 'available' },
    ]);
  });

  it('summarises a re-check with who asked and the service it re-checked', () => {
    expect(toDecisionRecordSummaryView(recheck, names)).toMatchObject({
      kind: 'recheck',
      sequence: 2,
      recheckedService: 'credit_bureau',
      requestedBy: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      outcome: 'AUTO_APPROVED',
      score: 742,
      grade: 'A',
      reasons: [],
    });
  });
});

describe('toDetail with decision records', () => {
  const application = {
    id: 'a-1',
    reference: 'APP-1',
    status: 'REFERRED',
    version: 4,
    amount: toDecimal('150000'),
    tenorMonths: 24,
    declaredMonthlyIncome: toDecimal('50000'),
    verifiedMonthlyIncome: toDecimal('50000'),
    createdAt: new Date('2026-11-28T01:00:00.000Z'),
  } as unknown as Application;

  /** `records` newest first, as the repository returns them; `current` is the head and `decided` the automated one. */
  const detailOf = (records: readonly DecisionRecord[]) => {
    const current = records[0] as DecisionRecord;
    const decided = records.find((record) => record.kind === 'automated') as DecisionRecord;
    return toDetail({
      application,
      applicant: { id: 'p-1', fullName: 'Maria Santos', customerRef: 'SYN-0001' },
      decision: toDecisionView(decided, product, ruleSet, scorecard),
      currentDecision: toCurrentDecisionView(current, product, ruleSet, scorecard, names),
      decisionRecords: records.map((record) => toDecisionRecordSummaryView(record, names)),
      consents: [],
      events: [],
      productLabel: 'Personal loan v1',
      recommendations: [],
      approverDecisions: [],
      viewerAuthority: null,
      actions: toCaseActions({ role: Role.LoanOfficer, status: ApplicationStatus.Referred, offer: NO_OFFER, current }),
      pricing: null,
      offer: null,
      acceptance: null,
      booking: null,
      loanAccount: null,
      disbursement: null,
      recordsAgree: null,
    });
  };

  it('for an automated-only case, gives the same record as decision and as currentDecision, and lists one record', () => {
    const detail = detailOf([automated]);

    expect(detail.currentDecision).toMatchObject({ ...detail.decision, id: 'rec-1', kind: 'automated', sequence: 1 });
    expect(detail.decisionRecords.map((record) => record.id)).toEqual(['rec-1']);
    expect(detail.actions.recheck).toEqual(['credit_bureau']);
  });

  it('for a re-checked case, keeps decision as the automated REFERRED record, gives the re-check as currentDecision, and lists newest first', () => {
    const detail = detailOf([recheck, automated]);

    // The booking checklist reads decision.outcome: it stays REFERRED, so a case a person approved reads "Approved", not "Auto-approved".
    expect(detail.decision).toMatchObject({ outcome: 'REFERRED', score: null, grade: null });
    expect(detail.decision.reasons.map((reason) => reason.code)).toEqual(['REF_BUREAU_UNAVAILABLE']);
    expect(detail.currentDecision).toMatchObject({ id: 'rec-2', kind: 'recheck', outcome: 'AUTO_APPROVED', score: 742, grade: 'A' });
    expect(detail.decisionRecords.map((record) => [record.id, record.kind])).toEqual([
      ['rec-2', 'recheck'],
      ['rec-1', 'automated'],
    ]);
    expect(detail.actions.recheck).toEqual([]);
  });
});

describe('toCaseActions: recheck', () => {
  const base = { status: ApplicationStatus.Referred, offer: NO_OFFER } as const;

  it('lists the services the current decision recorded as unavailable, to a loan officer on a REFERRED case', () => {
    expect(toCaseActions({ ...base, role: Role.LoanOfficer, current: automated }).recheck).toEqual(['credit_bureau']);
  });

  it('offers nothing once the current decision is the re-check, which has both services answering', () => {
    expect(toCaseActions({ ...base, role: Role.LoanOfficer, current: recheck }).recheck).toEqual([]);
  });

  it.each([Role.Approver, Role.LoanOperations, Role.LoanOperationsSupervisor, Role.TenantAdmin])('offers nothing to %s', (role) => {
    expect(toCaseActions({ ...base, role, current: automated }).recheck).toEqual([]);
  });

  it('offers nothing when the case is not REFERRED, or no decision is given', () => {
    expect(toCaseActions({ ...base, status: ApplicationStatus.Recommended, role: Role.LoanOfficer, current: automated }).recheck).toEqual([]);
    expect(toCaseActions({ ...base, role: Role.LoanOfficer }).recheck).toEqual([]);
  });
});

describe('toSummary (decision-recheck: "The case list shows the current decision")', () => {
  const maria = { fullName: 'Maria Santos', customerRef: 'SYN-0001' };
  const row = {
    id: 'a-1',
    reference: 'APP-1',
    status: 'REFERRED',
    amount: toDecimal('150000'),
    tenorMonths: 24,
    createdAt: new Date('2026-11-28T01:00:00.000Z'),
  } as unknown as Application;

  it('reads grade and first reason from the decision it is given: the automated one before a re-check', () => {
    expect(toSummary(row, maria, automated)).toMatchObject({
      status: 'REFERRED',
      grade: null,
      firstReason: 'Credit bureau unavailable (simulated outage): routed to manual review.',
    });
  });

  it('shows grade A and no reason for a re-check with no referral reasons, with the status still REFERRED', () => {
    expect(toSummary(row, maria, recheck)).toMatchObject({ status: 'REFERRED', grade: 'A', firstReason: null });
  });
});
