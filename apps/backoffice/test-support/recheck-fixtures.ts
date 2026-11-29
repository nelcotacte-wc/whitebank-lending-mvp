import type {
  ApplicationDetail,
  CaseActions,
  CurrentDecisionView,
  DecisionGrade,
  DecisionOutcome,
  DecisionReasonView,
  DecisionRecordSummaryView,
  ServiceResultView,
  SimulatedServiceKey,
} from '@whitebank-lending-mvp/core/api';
import {
  mariaApprovedCase,
  MARIA_DECISION_RECORD_ID,
  NO_CASE_ACTIONS,
  ramonDeclinedCase,
  RAMON_DECISION_RECORD_ID,
} from './application-fixtures';

// Synthetic API data for the re-check scenarios of the case page (AIM-27). Maria Santos and Ramon Cruz follow the
// personas of the automated-decision spec. Nothing here works out a rule: each case is the API's answer, written out.

export const RECHECK_RECORD_ID = '7e000000-0000-4000-8000-000000002101';
export const RECHECK_TIME = '2026-03-04T03:00:00.000Z';

export const PAOLO = { displayName: 'Paolo Tan', roleLabel: 'Loan officer' } as const;

const BUREAU_OUTAGE: ServiceResultView = {
  service: 'credit_bureau',
  serviceName: 'Credit bureau',
  simulated: true,
  provider: 'Simulated Credit Bureau',
  availability: 'unavailable',
  cause: 'outage',
  reference: null,
  details: {},
  at: '2026-03-02T01:15:30.000Z',
};

const KYC_OUTAGE: ServiceResultView = {
  service: 'kyc_aml',
  serviceName: 'KYC/AML screening',
  simulated: true,
  provider: 'Simulated KYC/AML Service',
  availability: 'unavailable',
  cause: 'outage',
  reference: null,
  details: {},
  at: '2026-03-02T01:15:30.000Z',
};

const BUREAU_REASON: DecisionReasonView = {
  code: 'REF_BUREAU_UNAVAILABLE',
  text: 'Credit bureau unavailable (simulated outage): routed to manual review.',
};

const KYC_REASON: DecisionReasonView = {
  code: 'REF_KYC_AML_UNAVAILABLE',
  text: 'KYC/AML unavailable (simulated outage): routed to manual review.',
};

export const CAN_RECHECK_BUREAU: CaseActions = { ...NO_CASE_ACTIONS, recheck: ['credit_bureau'] };
export const CAN_RECHECK_KYC: CaseActions = { ...NO_CASE_ACTIONS, recheck: ['kyc_aml'] };
export const CAN_RECHECK_BOTH: CaseActions = { ...NO_CASE_ACTIONS, recheck: ['credit_bureau', 'kyc_aml'] };

function summaryOfCurrent(record: CurrentDecisionView): DecisionRecordSummaryView {
  return {
    id: record.id,
    kind: record.kind,
    sequence: record.sequence,
    supersedesId: record.supersedesId,
    recheckedService: record.recheckedService,
    requestedBy: record.requestedBy,
    outcome: record.outcome,
    score: record.score,
    grade: record.grade,
    reasons: record.reasons,
    services: record.services,
    recordedAt: record.recordedAt,
  };
}

/**
 * Maria Santos's F1 case, referred because the simulated credit bureau was in outage: REFERRED, version 3, no score and
 * no grade, a loan officer may re-check the bureau. A re-check of KYC/AML has its own fixture below.
 */
export function mariaBureauOutageCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = mariaApprovedCase();
  const decision = {
    ...base.decision,
    outcome: 'REFERRED' as const,
    score: null,
    grade: null,
    reasons: [BUREAU_REASON],
    recommendedTerms: null,
    services: [BUREAU_OUTAGE, ...base.decision.services.filter(({ service }) => service === 'kyc_aml')],
  };
  const automated: CurrentDecisionView = {
    ...decision,
    id: MARIA_DECISION_RECORD_ID,
    kind: 'automated',
    sequence: 1,
    supersedesId: null,
    recheckedService: null,
    requestedBy: null,
  };
  return {
    ...base,
    status: 'REFERRED',
    version: 3,
    decision,
    currentDecision: automated,
    decisionRecords: [summaryOfCurrent(automated)],
    actions: CAN_RECHECK_BUREAU,
    ...overrides,
  };
}

/** Maria Santos's case referred because KYC/AML was in outage (score 742, grade A, as the spec has it). */
export function mariaKycOutageCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = mariaApprovedCase();
  const decision = {
    ...base.decision,
    outcome: 'REFERRED' as const,
    reasons: [KYC_REASON],
    recommendedTerms: null,
    services: [...base.decision.services.filter(({ service }) => service === 'credit_bureau'), KYC_OUTAGE],
  };
  const automated: CurrentDecisionView = {
    ...decision,
    id: MARIA_DECISION_RECORD_ID,
    kind: 'automated',
    sequence: 1,
    supersedesId: null,
    recheckedService: null,
    requestedBy: null,
  };
  return {
    ...base,
    status: 'REFERRED',
    version: 3,
    decision,
    currentDecision: automated,
    decisionRecords: [summaryOfCurrent(automated)],
    actions: CAN_RECHECK_KYC,
    ...overrides,
  };
}

export interface RecheckFinding {
  readonly service: SimulatedServiceKey;
  readonly outcome: DecisionOutcome;
  readonly score: number | null;
  readonly grade: DecisionGrade | null;
  readonly reasons: readonly DecisionReasonView[];
}

/**
 * An outage-referred case after one re-check: still REFERRED, one version higher, the automated decision (`decision`)
 * unchanged, `currentDecision` the re-check record by Paolo Tan, and both records listed newest first.
 */
export function recheckedCase(outage: ApplicationDetail, finding: RecheckFinding, overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const answered = outage.decision.services.map((result) =>
    result.service === finding.service ? { ...result, availability: 'available' as const, cause: null, reference: 'SIM-RECHECK-0001', at: RECHECK_TIME } : result,
  );
  const recheck: CurrentDecisionView = {
    ...outage.decision,
    id: RECHECK_RECORD_ID,
    kind: 'recheck',
    sequence: 2,
    supersedesId: outage.currentDecision.id,
    recheckedService: finding.service,
    requestedBy: PAOLO,
    outcome: finding.outcome,
    score: finding.score,
    grade: finding.grade,
    reasons: finding.reasons,
    recommendedTerms: finding.outcome === 'AUTO_DECLINED' ? null : { amount: '150000.00', tenorMonths: 24, note: null },
    services: answered,
    recordedAt: RECHECK_TIME,
  };
  return {
    ...outage,
    version: outage.version + 1,
    currentDecision: recheck,
    decisionRecords: [summaryOfCurrent(recheck), ...outage.decisionRecords],
    actions: { ...NO_CASE_ACTIONS, recommend: true },
    ...overrides,
  };
}

/** Maria's bureau-outage case re-checked to score 742, grade A, no referral reasons. */
export function mariaRecheckedCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return recheckedCase(
    mariaBureauOutageCase(),
    { service: 'credit_bureau', outcome: 'AUTO_APPROVED', score: 742, grade: 'A', reasons: [] },
    overrides,
  );
}

/** Ramon Cruz's case after a KYC/AML re-check that found a sanctions match: still REFERRED, decline-only. */
export function ramonRecheckedDeclineCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = ramonDeclinedCase();
  const decision = {
    ...base.decision,
    outcome: 'REFERRED' as const,
    reasons: [KYC_REASON],
    services: [...base.decision.services.filter(({ service }) => service === 'credit_bureau'), KYC_OUTAGE],
  };
  const automated: CurrentDecisionView = {
    ...decision,
    id: RAMON_DECISION_RECORD_ID,
    kind: 'automated',
    sequence: 1,
    supersedesId: null,
    recheckedService: null,
    requestedBy: null,
  };
  const outage: ApplicationDetail = {
    ...base,
    status: 'REFERRED',
    version: 3,
    decision,
    currentDecision: automated,
    decisionRecords: [summaryOfCurrent(automated)],
    actions: CAN_RECHECK_KYC,
  };
  return recheckedCase(
    outage,
    {
      service: 'kyc_aml',
      outcome: 'AUTO_DECLINED',
      score: null,
      grade: null,
      reasons: [{ code: 'KO_SANCTIONS', text: 'Possible match on the simulated sanctions list.' }],
    },
    { actions: { ...NO_CASE_ACTIONS, recommend: true }, ...overrides },
  );
}
