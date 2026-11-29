import {
  type AcceptanceView,
  APPLICATION_STATUS_LABELS,
  type ApplicationDetail,
  type ApplicationFormOptions,
  type ApplicationSummary,
  type BookingAttemptView,
  type BookingExceptionRow,
  type BookingView,
  type CaseActions,
  type CaseEventView,
  type ConsentView,
  type ConsoleHome,
  type CurrentDecisionView,
  type DecisionRecordSummaryView,
  type DecisionOutcome,
  type DecisionView,
  type DisbursementView,
  type LoanAccountDetailView,
  type OfferScheduleLineView,
  type OfferView,
  type RecordsAgreeView,
  type ReviewActorView,
  type ReplayResult,
  type ServiceResultView,
  type VersionsView,
} from '@whitebank-lending-mvp/core/api';

// Synthetic API data for the staff console scenario tests. Every name, reference and
// amount is made up; the applicants and outcomes follow the persona table of the
// automated-decision spec. Amounts are decimal strings, never numbers.

export const MARIA_ID = '0a1b2c3d-0001-4000-8000-000000000001';
export const JOEL_ID = '0a1b2c3d-0002-4000-8000-000000000002';
export const RAMON_ID = '0a1b2c3d-0003-4000-8000-000000000003';

export const MARIA_CASE_ID = '9f000000-0000-4000-8000-000000001001';
export const JOEL_CASE_ID = '9f000000-0000-4000-8000-000000001002';
export const RAMON_CASE_ID = '9f000000-0000-4000-8000-000000001003';

/** The decision record ids the API names in each case's "Automated decision" history entry. */
export const MARIA_DECISION_RECORD_ID = '7e000000-0000-4000-8000-000000002001';
export const JOEL_DECISION_RECORD_ID = '7e000000-0000-4000-8000-000000002002';
export const RAMON_DECISION_RECORD_ID = '7e000000-0000-4000-8000-000000002003';

/** The review fields of a case nobody has recommended, decided or priced yet; a test passes overrides for more. */
const NO_REVIEW_YET = {
  recommendations: [],
  approverDecisions: [],
  viewerAuthority: null,
  actions: { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] },
  pricing: null,
  offer: null,
  acceptance: null,
  booking: null,
  loanAccount: null,
  disbursement: null,
  recordsAgree: null,
} satisfies Pick<
  ApplicationDetail,
  | 'recommendations'
  | 'approverDecisions'
  | 'viewerAuthority'
  | 'actions'
  | 'pricing'
  | 'offer'
  | 'acceptance'
  | 'booking'
  | 'loanAccount'
  | 'disbursement'
  | 'recordsAgree'
>;

/** The reason the API records for the system's decision entry, for example "Automated decision: Auto-approved (decision record <id>)." */
export function automatedDecisionReason(outcome: DecisionOutcome, decisionRecordId: string): string {
  return `Automated decision: ${APPLICATION_STATUS_LABELS[outcome]} (decision record ${decisionRecordId}).`;
}

export const VERSIONS: VersionsView = {
  product: 'Personal loan v1',
  ruleSet: 'v1',
  scorecard: 'v1',
  engine: 'engine-v1',
};

const CONSENT_TIME = '2026-03-02T01:15:30.000Z';
const DECIDED_TIME = '2026-03-02T01:15:31.000Z';

function consents(recordedBy: string): readonly ConsentView[] {
  return [
    { type: 'credit_bureau_check', textVersion: 'v1', channel: 'branch_assisted', givenAt: CONSENT_TIME, recordedBy },
    { type: 'data_processing', textVersion: 'v1', channel: 'branch_assisted', givenAt: CONSENT_TIME, recordedBy },
    { type: 'terms_and_conditions', textVersion: 'v1', channel: 'branch_assisted', givenAt: CONSENT_TIME, recordedBy },
  ];
}

function history(
  decidedTo: 'AUTO_APPROVED' | 'REFERRED' | 'AUTO_DECLINED',
  decisionReason: string,
): readonly CaseEventView[] {
  const noChange = { before: {}, after: {} };
  // Oldest first here; the API sends newest first, so the fixture is reversed below.
  const oldestFirst: CaseEventView[] = [
    {
      sequence: 1,
      occurredAt: '2026-03-02T01:15:29.000Z',
      actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      fromStatus: null,
      toStatus: 'DRAFT',
      reason: 'Application captured',
      changes: { before: {}, after: { status: 'DRAFT' } },
    },
    {
      sequence: 2,
      occurredAt: '2026-03-02T01:15:30.000Z',
      actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      fromStatus: 'DRAFT',
      toStatus: 'SUBMITTED',
      reason: 'Application submitted',
      changes: noChange,
    },
    {
      sequence: 3,
      occurredAt: DECIDED_TIME,
      actor: { kind: 'system', displayName: 'System (automated decision)', roleLabel: 'System' },
      fromStatus: 'SUBMITTED',
      toStatus: decidedTo,
      reason: decisionReason,
      changes: noChange,
    },
  ];
  return oldestFirst.reverse();
}

/** The case's only decision record so far: the automated decision, which is also its current decision (AIM-27). */
function automatedRecord(decision: DecisionView, id: string): CurrentDecisionView {
  return { ...decision, id, kind: 'automated', sequence: 1, supersedesId: null, recheckedService: null, requestedBy: null };
}

function automatedSummary(decision: DecisionView, id: string): DecisionRecordSummaryView {
  return {
    id,
    kind: 'automated',
    sequence: 1,
    supersedesId: null,
    recheckedService: null,
    requestedBy: null,
    outcome: decision.outcome,
    score: decision.score,
    grade: decision.grade,
    reasons: decision.reasons,
    services: decision.services,
    recordedAt: decision.recordedAt,
  };
}

const BUREAU_FULL_MARIA: ServiceResultView = {
  service: 'credit_bureau',
  serviceName: 'Credit bureau',
  simulated: true,
  provider: 'Simulated Credit Bureau',
  availability: 'available',
  cause: null,
  reference: 'SIM-CB-0001',
  details: { fileDepth: 'full', tradeLines: 6, creditHistoryYears: 7, existingDefault: false, recentMissedPayment: false, monthlyObligations: '12000.00' },
  at: DECIDED_TIME,
};

const KYC_CLEAR: ServiceResultView = {
  service: 'kyc_aml',
  serviceName: 'KYC/AML screening',
  simulated: true,
  provider: 'Simulated KYC/AML Service',
  availability: 'available',
  cause: null,
  reference: 'SIM-KYC-0001',
  details: { identityVerified: true, sanctionsMatch: false },
  at: DECIDED_TIME,
};

/** Maria Santos: F1, AUTO_APPROVED, score 742, grade A, no reasons. */
export function mariaApprovedCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const decision: DecisionView = {
    outcome: 'AUTO_APPROVED',
    score: 742,
    grade: 'A',
    reasons: [],
    recommendedTerms: { amount: '150000.00', tenorMonths: 24, note: null },
    inputs: {
      amount: '150000.00',
      tenorMonths: 24,
      declaredMonthlyIncome: '85000.00',
      verifiedMonthlyIncome: '85000.00',
      employmentType: 'employed',
      ageYears: 38,
      decisionDate: '2026-03-02',
    },
    services: [BUREAU_FULL_MARIA, KYC_CLEAR],
    derived: { debtToIncome: '0.141176', incomeVariance: '0' },
    rules: [
      { id: 'age', kind: 'knockout', result: 'pass', value: '38', threshold: '21-65' },
      { id: 'sanctions', kind: 'knockout', result: 'pass', value: 'clear', threshold: 'clear' },
      { id: 'existing_default', kind: 'knockout', result: 'pass', value: 'no', threshold: 'no' },
      { id: 'decline_band', kind: 'band', result: 'pass', value: '742', threshold: '>= 600' },
      { id: 'dti', kind: 'trigger', result: 'pass', value: '0.141176', threshold: '0.4' },
      { id: 'income_mismatch', kind: 'trigger', result: 'pass', value: '0', threshold: '0.15' },
      { id: 'thin_file', kind: 'trigger', result: 'pass', value: 'full', threshold: null },
      { id: 'above_auto_limit', kind: 'trigger', result: 'pass', value: '150000.00', threshold: '300000.00' },
      { id: 'refer_band', kind: 'trigger', result: 'pass', value: '742', threshold: '600-699' },
      { id: 'bureau_unavailable', kind: 'trigger', result: 'pass', value: 'available', threshold: 'available' },
      { id: 'kyc_aml_unavailable', kind: 'trigger', result: 'pass', value: 'available', threshold: 'available' },
      { id: 'identity_verified', kind: 'trigger', result: 'pass', value: 'verified', threshold: 'verified' },
    ],
    scoreBreakdown: {
      lines: [
        { key: 'base', label: 'Base points', detail: null, points: 552 },
        { key: 'creditHistoryYears', label: 'Credit history', detail: '7 years', points: 70 },
        { key: 'fileDepth', label: 'Bureau file depth', detail: 'Full file', points: 45 },
        { key: 'debtToIncome', label: 'Debt-to-income', detail: '14.1%', points: 45 },
        { key: 'employmentType', label: 'Employment type', detail: 'Employed', points: 30 },
        { key: 'recentMissedPayment', label: 'Recent missed payment', detail: 'None', points: 0 },
      ],
      total: 742,
    },
    versions: VERSIONS,
    recordedAt: DECIDED_TIME,
  };
  return {
    id: MARIA_CASE_ID,
    reference: 'APP-1001',
    status: 'AUTO_APPROVED',
    version: 3,
    applicant: { id: MARIA_ID, displayName: 'Maria Santos', customerReference: 'SYN-0001', ageYears: 38 },
    productLabel: 'Personal loan v1',
    amount: '150000.00',
    tenorMonths: 24,
    declaredMonthlyIncome: '85000.00',
    verifiedMonthlyIncome: '85000.00',
    consents: consents('Paolo Tan'),
    decision,
    currentDecision: automatedRecord(decision, MARIA_DECISION_RECORD_ID),
    decisionRecords: [automatedSummary(decision, MARIA_DECISION_RECORD_ID)],
    history: history('AUTO_APPROVED', automatedDecisionReason('AUTO_APPROVED', MARIA_DECISION_RECORD_ID)),
    createdAt: '2026-03-02T01:15:29.000Z',
    ...NO_REVIEW_YET,
    ...overrides,
  };
}

/** Joel Reyes: F2, REFERRED, 200000.00 over 24 months, score 612, grade C. */
export function joelReferredCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const decision: DecisionView = {
    outcome: 'REFERRED',
    score: 612,
    grade: 'C',
    reasons: [
      { code: 'REF_THIN_FILE', text: 'Thin credit bureau file: 1 trade line.' },
      { code: 'REF_SCORE_BAND', text: 'Score 612 is in the referral band (600–699).' },
    ],
    recommendedTerms: { amount: '160000.00', tenorMonths: 24, note: null },
    inputs: {
      amount: '200000.00',
      tenorMonths: 24,
      declaredMonthlyIncome: '40000.00',
      verifiedMonthlyIncome: '40000.00',
      employmentType: 'employed',
      ageYears: 34,
      decisionDate: '2026-03-03',
    },
    services: [
      {
        service: 'credit_bureau',
        serviceName: 'Credit bureau',
        simulated: true,
        provider: 'Simulated Credit Bureau',
        availability: 'available',
        cause: null,
        reference: 'SIM-CB-0002',
        details: { fileDepth: 'thin', tradeLines: 1, creditHistoryYears: 0, existingDefault: false, recentMissedPayment: false, monthlyObligations: '12000.00' },
        at: DECIDED_TIME,
      },
      { ...KYC_CLEAR, reference: 'SIM-KYC-0002' },
    ],
    derived: { debtToIncome: '0.3', incomeVariance: '0' },
    rules: [
      { id: 'age', kind: 'knockout', result: 'pass', value: '34', threshold: '21-65' },
      { id: 'sanctions', kind: 'knockout', result: 'pass', value: 'clear', threshold: 'clear' },
      { id: 'existing_default', kind: 'knockout', result: 'pass', value: 'no', threshold: 'no' },
      { id: 'decline_band', kind: 'band', result: 'pass', value: '612', threshold: '>= 600' },
      { id: 'dti', kind: 'trigger', result: 'pass', value: '0.3', threshold: '0.4' },
      { id: 'income_mismatch', kind: 'trigger', result: 'pass', value: '0', threshold: '0.15' },
      { id: 'thin_file', kind: 'trigger', result: 'warn', value: 'thin', threshold: null },
      { id: 'above_auto_limit', kind: 'trigger', result: 'pass', value: '200000.00', threshold: '300000.00' },
      { id: 'refer_band', kind: 'trigger', result: 'warn', value: '612', threshold: '600-699' },
      { id: 'bureau_unavailable', kind: 'trigger', result: 'pass', value: 'available', threshold: 'available' },
      { id: 'kyc_aml_unavailable', kind: 'trigger', result: 'pass', value: 'available', threshold: 'available' },
      { id: 'identity_verified', kind: 'trigger', result: 'pass', value: 'verified', threshold: 'verified' },
    ],
    scoreBreakdown: {
      lines: [
        { key: 'base', label: 'Base points', detail: null, points: 552 },
        { key: 'creditHistoryYears', label: 'Credit history', detail: '0 years', points: 0 },
        { key: 'fileDepth', label: 'Bureau file depth', detail: 'Thin file', points: 5 },
        { key: 'debtToIncome', label: 'Debt-to-income', detail: '30%', points: 25 },
        { key: 'employmentType', label: 'Employment type', detail: 'Employed', points: 30 },
        { key: 'recentMissedPayment', label: 'Recent missed payment', detail: 'None', points: 0 },
      ],
      total: 612,
    },
    versions: VERSIONS,
    recordedAt: DECIDED_TIME,
  };
  return {
    id: JOEL_CASE_ID,
    reference: 'APP-1002',
    status: 'REFERRED',
    version: 3,
    applicant: { id: JOEL_ID, displayName: 'Joel Reyes', customerReference: 'SYN-0002', ageYears: 34 },
    productLabel: 'Personal loan v1',
    amount: '200000.00',
    tenorMonths: 24,
    declaredMonthlyIncome: '40000.00',
    verifiedMonthlyIncome: '40000.00',
    consents: consents('Paolo Tan'),
    decision,
    currentDecision: automatedRecord(decision, JOEL_DECISION_RECORD_ID),
    decisionRecords: [automatedSummary(decision, JOEL_DECISION_RECORD_ID)],
    history: history('REFERRED', automatedDecisionReason('REFERRED', JOEL_DECISION_RECORD_ID)),
    createdAt: '2026-03-02T01:15:29.000Z',
    ...NO_REVIEW_YET,
    ...overrides,
  };
}

/** Ramon Cruz: AUTO_DECLINED on a sanctions knockout, not scored. */
export function ramonDeclinedCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const decision: DecisionView = {
    outcome: 'AUTO_DECLINED',
    score: null,
    grade: null,
    reasons: [{ code: 'KO_SANCTIONS', text: 'Possible match on the simulated sanctions list.' }],
    recommendedTerms: null,
    inputs: {
      amount: '100000.00',
      tenorMonths: 12,
      declaredMonthlyIncome: '70000.00',
      verifiedMonthlyIncome: '70000.00',
      employmentType: 'employed',
      ageYears: 45,
      decisionDate: '2026-03-04',
    },
    services: [
      {
        service: 'credit_bureau',
        serviceName: 'Credit bureau',
        simulated: true,
        provider: 'Simulated Credit Bureau',
        availability: 'available',
        cause: null,
        reference: 'SIM-CB-0003',
        details: { fileDepth: 'full', tradeLines: 4, creditHistoryYears: 9, existingDefault: false, recentMissedPayment: false, monthlyObligations: '18000.00' },
        at: DECIDED_TIME,
      },
      {
        service: 'kyc_aml',
        serviceName: 'KYC/AML screening',
        simulated: true,
        provider: 'Simulated KYC/AML Service',
        availability: 'available',
        cause: null,
        reference: 'SIM-KYC-0003',
        details: { identityVerified: true, sanctionsMatch: true, sanctionsList: 'Simulated sanctions list', entryName: 'SIMULATED WATCHLIST ENTRY 0003' },
        at: DECIDED_TIME,
      },
    ],
    derived: { debtToIncome: '0.257143', incomeVariance: '0' },
    rules: [
      { id: 'age', kind: 'knockout', result: 'pass', value: '45', threshold: '21-65' },
      { id: 'sanctions', kind: 'knockout', result: 'fail', value: 'match', threshold: 'clear' },
      { id: 'existing_default', kind: 'knockout', result: 'pass', value: 'no', threshold: 'no' },
      { id: 'decline_band', kind: 'band', result: 'not_evaluated', value: null, threshold: '>= 600' },
      { id: 'dti', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
      { id: 'income_mismatch', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
      { id: 'thin_file', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
      { id: 'above_auto_limit', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
      { id: 'refer_band', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
      { id: 'bureau_unavailable', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
      { id: 'kyc_aml_unavailable', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
      { id: 'identity_verified', kind: 'trigger', result: 'not_evaluated', value: null, threshold: 'verified' },
    ],
    scoreBreakdown: null,
    versions: VERSIONS,
    recordedAt: DECIDED_TIME,
  };
  return {
    id: RAMON_CASE_ID,
    reference: 'APP-1003',
    status: 'AUTO_DECLINED',
    version: 3,
    applicant: { id: RAMON_ID, displayName: 'Ramon Cruz', customerReference: 'SYN-0003', ageYears: 45 },
    productLabel: 'Personal loan v1',
    amount: '100000.00',
    tenorMonths: 12,
    declaredMonthlyIncome: '70000.00',
    verifiedMonthlyIncome: '70000.00',
    consents: consents('Paolo Tan'),
    decision,
    currentDecision: automatedRecord(decision, RAMON_DECISION_RECORD_ID),
    decisionRecords: [automatedSummary(decision, RAMON_DECISION_RECORD_ID)],
    history: history('AUTO_DECLINED', automatedDecisionReason('AUTO_DECLINED', RAMON_DECISION_RECORD_ID)),
    createdAt: '2026-03-02T01:15:29.000Z',
    ...NO_REVIEW_YET,
    ...overrides,
  };
}

/** The list row the API would send for a case. */
export function summaryOf(detail: ApplicationDetail, createdAt: string): ApplicationSummary {
  return {
    id: detail.id,
    reference: detail.reference,
    applicantName: detail.applicant.displayName,
    customerReference: detail.applicant.customerReference,
    amount: detail.amount,
    tenorMonths: detail.tenorMonths,
    status: detail.status,
    grade: detail.decision.grade,
    firstReason: detail.decision.reasons[0]?.text ?? null,
    createdAt,
  };
}

export const MARIA_SUMMARY = summaryOf(mariaApprovedCase(), '2026-03-02T01:15:29.000Z');
export const JOEL_SUMMARY = summaryOf(joelReferredCase(), '2026-03-03T02:00:00.000Z');
export const RAMON_SUMMARY = summaryOf(ramonDeclinedCase(), '2026-03-04T03:00:00.000Z');

/** Joel Reyes's replay: the stored decision is recomputed and matches. */
export function joelReplayMatches(): ReplayResult {
  const snapshot = {
    outcome: 'REFERRED' as const,
    score: 612,
    grade: 'C' as const,
    reasonCodes: ['REF_THIN_FILE', 'REF_SCORE_BAND'] as const,
    recommendedAmount: '160000.00',
    recommendedTenorMonths: 24,
  };
  return {
    matches: true,
    engineVersion: 'engine-v1',
    versions: VERSIONS,
    stored: { ...snapshot, reasonCodes: [...snapshot.reasonCodes] },
    replayed: { ...snapshot, reasonCodes: [...snapshot.reasonCodes] },
    cannotReplayReason: null,
    differences: [],
  };
}

export const FORM_OPTIONS: ApplicationFormOptions = {
  applicants: [
    { id: MARIA_ID, displayName: 'Maria Santos', customerReference: 'SYN-0001' },
    { id: JOEL_ID, displayName: 'Joel Reyes', customerReference: 'SYN-0002' },
    { id: RAMON_ID, displayName: 'Ramon Cruz', customerReference: 'SYN-0003' },
  ],
  product: {
    code: 'PL',
    name: 'Personal loan',
    version: 1,
    label: 'Personal loan v1',
    minAmount: '20000.00',
    maxAmount: '500000.00',
    minTenorMonths: 6,
    maxTenorMonths: 36,
  },
};

export function homeFor(
  role: 'loan_officer' | 'approver',
  available: ConsoleHome['available'],
): ConsoleHome {
  const user =
    role === 'loan_officer'
      ? { id: 'u-paolo', displayName: 'Paolo Tan', role }
      : { id: 'u-rina', displayName: 'Rina Aquino', role };
  return { user, console: 'backoffice', available, upcoming: [] };
}

export const CASE_LIST_LINK = { key: 'case-list', label: 'Case list', href: '/cases' };
export const NEW_APPLICATION_LINK = { key: 'new-application', label: 'New application', href: '/applications/new' };

// ---------------------------------------------------------------------------
// Offers and acceptances (AIM-6), as the API sends them. The figures are the core's quote.
// ---------------------------------------------------------------------------

const PAOLO = { displayName: 'Paolo Tan', roleLabel: 'Loan officer' } as const;

/** Maria Santos's F1 offer: 150000.00 over 24 months, grade A, exactly what she requested. */
export const MARIA_OFFER: OfferView = {
  id: '5e000000-0000-4000-8000-000000004001',
  basis: 'recommended_terms',
  amount: '150000.00',
  tenorMonths: 24,
  grade: 'A',
  monthlyAddOnRatePercent: '1.2000',
  processingFeeRatePercent: '2.0000',
  interest: '43200.00',
  totalOfPayments: '193200.00',
  processingFee: '3000.00',
  netProceeds: '147000.00',
  regularInstalment: '8050.00',
  finalInstalment: '8050.00',
  instalmentCount: 24,
  valueDate: '2026-11-28',
  maturityDate: '2028-11-28',
  schedule: [],
  quoteProvider: 'Simulated core banking',
  quoteReference: 'SIM-QT-0123456789abcdef',
  simulated: true,
  preparedBy: PAOLO,
  preparedAt: '2026-11-28T03:00:00.000Z',
  differenceFromRequest: null,
};

/** Joel Reyes's F2 offer: the approved counter-offer 120000.00 over 36 months, grade C, against 200000.00 over 24 requested. */
export const JOEL_OFFER: OfferView = {
  id: '5e000000-0000-4000-8000-000000004002',
  basis: 'approved_terms',
  amount: '120000.00',
  tenorMonths: 36,
  grade: 'C',
  monthlyAddOnRatePercent: '1.6000',
  processingFeeRatePercent: '2.0000',
  interest: '69120.00',
  totalOfPayments: '189120.00',
  processingFee: '2400.00',
  netProceeds: '117600.00',
  regularInstalment: '5253.33',
  finalInstalment: '5253.45',
  instalmentCount: 36,
  valueDate: '2026-11-28',
  maturityDate: '2029-11-28',
  schedule: [],
  quoteProvider: 'Simulated core banking',
  quoteReference: 'SIM-QT-fedcba9876543210',
  simulated: true,
  preparedBy: PAOLO,
  preparedAt: '2026-11-28T03:05:00.000Z',
  differenceFromRequest: {
    requestedAmount: '200000.00',
    requestedTenorMonths: 24,
    amountDiffers: true,
    tenorDiffers: true,
    text: 'Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer.',
  },
};

/** Maria Santos's acceptance of her offer, recorded by Paolo Tan. */
export const MARIA_ACCEPTANCE: AcceptanceView = {
  id: '5e000000-0000-4000-8000-000000005001',
  offerId: MARIA_OFFER.id,
  acceptedByName: 'Maria Santos',
  recordedBy: PAOLO,
  signatureReference: 'SIM-ES-0123456789AB',
  signatureProvider: 'Simulated e-signature',
  simulated: true,
  signedAt: '2026-11-28T04:00:00.000Z',
};

// ---------------------------------------------------------------------------
// Booking, loan account, payout and records agree (AIM-7, AIM-8), as the API sends them.
// Maria Santos is F1 (150000.00 over 24 months, 24 x 8050.00), Joel Reyes is F2 (120000.00 over 36 months,
// 35 x 5253.33 and a last instalment of 5253.45). Every account number and reference is made up.
// ---------------------------------------------------------------------------

export const MARCO: ReviewActorView = { displayName: 'Marco Bautista', roleLabel: 'Loan operations' };
export const ELLA: ReviewActorView = { displayName: 'Ella Reyes', roleLabel: 'Loan operations supervisor' };

export const MARIA_DESTINATION = '100200300401';
export const JOEL_DESTINATION = '100200300402';
export const MARIA_ACCOUNT_NUMBER = 'SIM-LA-482913';
export const JOEL_ACCOUNT_NUMBER = 'SIM-LA-482914';
export const MARIA_PAYOUT_REFERENCE = 'SIM-DB-715204';
export const JOEL_PAYOUT_REFERENCE = 'SIM-DB-715205';

/** Joel Reyes's counter-offer was accepted with this signature. */
export const JOEL_ACCEPTANCE: AcceptanceView = {
  id: '5e000000-0000-4000-8000-000000005002',
  offerId: JOEL_OFFER.id,
  acceptedByName: 'Joel Reyes',
  recordedBy: PAOLO,
  signatureReference: 'SIM-ES-FEDCBA987654',
  signatureProvider: 'Simulated e-signature',
  simulated: true,
  signedAt: '2026-11-28T04:10:00.000Z',
};

/** Every action the API can offer, all off. A test turns on what the viewer's role may do. */
export const NO_CASE_ACTIONS: CaseActions = {
  recommend: false,
  decide: false,
  prepareOffer: false,
  acceptOffer: false,
  submitBooking: false,
  checkBooking: false,
  retryBooking: false,
  retryDisbursement: false,
  recheck: [],
};

/** Marco Bautista (loan operations) on an OFFER_ACCEPTED case. */
export const CAN_SUBMIT_BOOKING: CaseActions = { ...NO_CASE_ACTIONS, submitBooking: true };
/** Ella Reyes (supervisor, not the maker) on a BOOKING_PENDING_CHECK case. */
export const CAN_CHECK_BOOKING: CaseActions = { ...NO_CASE_ACTIONS, checkBooking: true };
/** Marco Bautista on a BOOKING_FAILED case whose latest cause is `unavailable`. */
export const CAN_RETRY_BOOKING: CaseActions = { ...NO_CASE_ACTIONS, retryBooking: true };
/** Marco Bautista on a BOOKED case whose payout failed as `unavailable` or never started. */
export const CAN_RETRY_DISBURSEMENT: CaseActions = { ...NO_CASE_ACTIONS, retryDisbursement: true };

const BOOKING_TIME = '2026-11-28T05:00:00.000Z';
const CHECK_TIME = '2026-11-28T06:00:00.000Z';

function historyEntry(
  sequence: number,
  occurredAt: string,
  actor: ReviewActorView,
  fromStatus: CaseEventView['fromStatus'],
  toStatus: CaseEventView['toStatus'],
  reason: string,
): CaseEventView {
  return { sequence, occurredAt, actor: { kind: 'staff', ...actor }, fromStatus, toStatus, reason, changes: { before: {}, after: {} } };
}

/** The history entry Paolo Tan's recorded acceptance leaves (sequence 4). */
export function acceptedEntry(acceptance: AcceptanceView): CaseEventView {
  return historyEntry(
    4,
    acceptance.signedAt,
    PAOLO,
    'AUTO_APPROVED',
    'OFFER_ACCEPTED',
    `Borrower accepted the offer; signed with Simulated e-signature, reference ${acceptance.signatureReference}.`,
  );
}

/** One call to the core (`book`) or to the payout service (`disburse`); an unavailable outage unless a test says otherwise. */
export function bookingAttempt(overrides: Partial<BookingAttemptView> & Pick<BookingAttemptView, 'sequence'>): BookingAttemptView {
  return {
    kind: 'book',
    requestKind: 'check',
    outcome: 'unavailable',
    unavailableCause: 'outage',
    rejectionCode: null,
    mismatchFields: [],
    accountNumber: null,
    netAmount: null,
    processingFee: null,
    disbursementReference: null,
    disbursedAmount: null,
    resultingStatus: 'BOOKING_FAILED',
    resultingVersion: 6,
    triggeredBy: ELLA,
    createdAt: CHECK_TIME,
    ...overrides,
  };
}

/**
 * The booking Marco Bautista submitted, as Ella Reyes (not the maker) is shown it: no checker and no attempts until a
 * test adds them. The API's own figures are Maria Santos's: net proceeds 147000.00 after the 3000.00 fee. Override
 * `viewerIsMaker: true` for the maker looking at it.
 */
export function bookingOf(destinationAccount: string, overrides: Partial<BookingView> = {}): BookingView {
  return {
    id: '8b000000-0000-4000-8000-000000006001',
    maker: MARCO,
    checker: null,
    destinationAccount,
    createdAt: BOOKING_TIME,
    checkedAt: null,
    attempts: [],
    viewerIsMaker: false,
    netProceeds: '147000.00',
    processingFee: '3000.00',
    ...overrides,
  };
}

/** The booking after Ella Reyes checked it; the attempts are what the core and the payout service answered. */
export function checkedBookingOf(destinationAccount: string, attempts: readonly BookingAttemptView[]): BookingView {
  return bookingOf(destinationAccount, { checker: ELLA, checkedAt: CHECK_TIME, attempts });
}

/** The successful book attempt of a check. */
export function bookSucceeded(accountNumber: string, netAmount: string, processingFee: string): BookingAttemptView {
  return bookingAttempt({
    sequence: 1,
    outcome: 'succeeded',
    unavailableCause: null,
    accountNumber,
    netAmount,
    processingFee,
    resultingStatus: 'BOOKED',
    resultingVersion: 6,
  });
}

/** A payout attempt that failed as `unavailable`. */
export function payoutUnavailable(sequence: number, cause: 'outage' | 'timeout', accountNumber: string): BookingAttemptView {
  return bookingAttempt({
    sequence,
    kind: 'disburse',
    requestKind: sequence === 2 ? 'check' : 'payout_retry',
    outcome: 'unavailable',
    unavailableCause: cause,
    accountNumber,
    resultingStatus: 'BOOKED',
    resultingVersion: 6,
  });
}

/** The records-agree view of a case whose three comparisons agree. */
export const RECORDS_AGREE: RecordsAgreeView = {
  decisionAndOffer: { agrees: true, differingFields: [], text: 'Agrees' },
  offerAndLoanAccount: { agrees: true, differingFields: [], text: 'Agrees' },
  payoutAndLoanAccount: { agrees: true, differingFields: [], text: 'Agrees' },
};

function addMonths(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number];
  const index = year * 12 + (month - 1) + months;
  const newYear = Math.floor(index / 12);
  const newMonth = (index % 12) + 1;
  return `${newYear}-${String(newMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Maria Santos's 24 lines: 8050.00 = 6250.00 + 1800.00, due on the 1st from 1 Jan 2027. */
export const MARIA_SCHEDULE: readonly OfferScheduleLineView[] = Array.from({ length: 24 }, (_, index) => ({
  instalmentNumber: index + 1,
  dueDate: addMonths('2026-12-01', index + 1),
  instalment: '8050.00',
  principalPart: '6250.00',
  interestPart: '1800.00',
}));

/** Joel Reyes's 36 lines: 35 of 5253.33 = 3333.33 + 1920.00, then 5253.45 = 3333.45 + 1920.00 due 2029-12-15. */
export const JOEL_SCHEDULE: readonly OfferScheduleLineView[] = Array.from({ length: 36 }, (_, index) => {
  const last = index === 35;
  return {
    instalmentNumber: index + 1,
    dueDate: addMonths('2026-12-15', index + 1),
    instalment: last ? '5253.45' : '5253.33',
    principalPart: last ? '3333.45' : '3333.33',
    interestPart: '1920.00',
  };
});

/** The account the simulated core holds for Maria Santos. */
export const MARIA_ACCOUNT: LoanAccountDetailView = {
  accountNumber: MARIA_ACCOUNT_NUMBER,
  principal: '150000.00',
  tenorMonths: 24,
  monthlyAddOnRatePercent: '1.2000',
  processingFeeRatePercent: '2.0000',
  interest: '43200.00',
  totalOfPayments: '193200.00',
  processingFee: '3000.00',
  valueDate: '2026-12-01',
  maturityDate: '2028-12-01',
  schedule: MARIA_SCHEDULE,
  provider: 'Simulated core banking',
  simulated: true,
};

/** The account the simulated core holds for Joel Reyes, booked with value date 2026-12-15. */
export const JOEL_ACCOUNT: LoanAccountDetailView = {
  accountNumber: JOEL_ACCOUNT_NUMBER,
  principal: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6000',
  processingFeeRatePercent: '2.0000',
  interest: '69120.00',
  totalOfPayments: '189120.00',
  processingFee: '2400.00',
  valueDate: '2026-12-15',
  maturityDate: '2029-12-15',
  schedule: JOEL_SCHEDULE,
  provider: 'Simulated core banking',
  simulated: true,
};

export const MARIA_DISBURSEMENT: DisbursementView = {
  reference: MARIA_PAYOUT_REFERENCE,
  accountNumber: MARIA_ACCOUNT_NUMBER,
  netAmount: '147000.00',
  processingFeeDeducted: '3000.00',
  destinationAccount: MARIA_DESTINATION,
  disbursedAt: '2026-11-28T06:00:05.000Z',
  provider: 'Simulated disbursement',
  simulated: true,
};

export const JOEL_DISBURSEMENT: DisbursementView = {
  reference: JOEL_PAYOUT_REFERENCE,
  accountNumber: JOEL_ACCOUNT_NUMBER,
  netAmount: '117600.00',
  processingFeeDeducted: '2400.00',
  destinationAccount: JOEL_DESTINATION,
  disbursedAt: '2026-11-28T06:10:05.000Z',
  provider: 'Simulated disbursement',
  simulated: true,
};

/** Maria Santos's case once Paolo Tan recorded the acceptance (OFFER_ACCEPTED, version 4), with no actions for the viewer. */
export function mariaOfferAcceptedCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = mariaApprovedCase();
  return mariaApprovedCase({
    status: 'OFFER_ACCEPTED',
    version: 4,
    offer: MARIA_OFFER,
    acceptance: MARIA_ACCEPTANCE,
    history: [acceptedEntry(MARIA_ACCEPTANCE), ...base.history],
    ...overrides,
  });
}

/** Joel Reyes's case once his counter-offer was accepted (OFFER_ACCEPTED, version 4), with no actions for the viewer. */
export function joelOfferAcceptedCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = joelReferredCase();
  return joelReferredCase({
    status: 'OFFER_ACCEPTED',
    version: 4,
    offer: JOEL_OFFER,
    acceptance: JOEL_ACCEPTANCE,
    history: [acceptedEntry(JOEL_ACCEPTANCE), ...base.history],
    ...overrides,
  });
}

/** Maria Santos's case after Marco Bautista submitted the booking (BOOKING_PENDING_CHECK, version 5). */
export function mariaPendingCheckCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = mariaOfferAcceptedCase();
  return mariaOfferAcceptedCase({
    status: 'BOOKING_PENDING_CHECK',
    version: 5,
    booking: bookingOf(MARIA_DESTINATION),
    history: [
      historyEntry(5, BOOKING_TIME, MARCO, 'OFFER_ACCEPTED', 'BOOKING_PENDING_CHECK', 'Booking submitted for check. Payout to synthetic account ending 0401.'),
      ...base.history,
    ],
    ...overrides,
  });
}

/** Maria Santos's case after a check whose core call failed (BOOKING_FAILED, version 6); `attempts` are the failed attempts. */
export function mariaBookingFailedCase(attempts: readonly BookingAttemptView[], overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = mariaPendingCheckCase();
  return mariaPendingCheckCase({
    status: 'BOOKING_FAILED',
    version: 6,
    booking: checkedBookingOf(MARIA_DESTINATION, attempts),
    history: [
      historyEntry(6, CHECK_TIME, ELLA, 'BOOKING_PENDING_CHECK', 'BOOKING_FAILED', 'Core banking (simulated) is unavailable (outage); no account was created.'),
      ...base.history,
    ],
    ...overrides,
  });
}

/** Maria Santos's BOOKED case; `payoutAttempts` are the payout attempts (none: the payout never started). */
export function mariaBookedCase(payoutAttempts: readonly BookingAttemptView[] = [], overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = mariaPendingCheckCase();
  return mariaPendingCheckCase({
    status: 'BOOKED',
    version: 6,
    booking: checkedBookingOf(MARIA_DESTINATION, [bookSucceeded(MARIA_ACCOUNT_NUMBER, '147000.00', '3000.00'), ...payoutAttempts]),
    loanAccount: { status: 'available', account: MARIA_ACCOUNT },
    recordsAgree: { ...RECORDS_AGREE, payoutAndLoanAccount: null },
    history: [
      historyEntry(6, CHECK_TIME, ELLA, 'BOOKING_PENDING_CHECK', 'BOOKED', `Checked and booked. Loan account ${MARIA_ACCOUNT_NUMBER} (Simulated core banking).`),
      ...base.history,
    ],
    ...overrides,
  });
}

/** Maria Santos's DISBURSED case (version 7), paid by Ella Reyes's check. */
export function mariaDisbursedCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const booked = mariaBookedCase();
  return mariaBookedCase([], {
    status: 'DISBURSED',
    version: 7,
    disbursement: MARIA_DISBURSEMENT,
    recordsAgree: RECORDS_AGREE,
    history: [
      historyEntry(
        7,
        MARIA_DISBURSEMENT.disbursedAt,
        ELLA,
        'BOOKED',
        'DISBURSED',
        `Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference ${MARIA_PAYOUT_REFERENCE} (Simulated disbursement).`,
      ),
      ...booked.history,
    ],
    ...overrides,
  });
}

/** Joel Reyes's DISBURSED case (version 7): counter-offer 120000.00 over 36 months, 36 schedule lines. */
export function joelDisbursedCase(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = joelOfferAcceptedCase();
  return joelOfferAcceptedCase({
    status: 'DISBURSED',
    version: 7,
    booking: checkedBookingOf(JOEL_DESTINATION, [bookSucceeded(JOEL_ACCOUNT_NUMBER, '117600.00', '2400.00')]),
    loanAccount: { status: 'available', account: JOEL_ACCOUNT },
    disbursement: JOEL_DISBURSEMENT,
    recordsAgree: RECORDS_AGREE,
    history: [
      historyEntry(
        7,
        JOEL_DISBURSEMENT.disbursedAt,
        ELLA,
        'BOOKED',
        'DISBURSED',
        `Disbursed ₱117,600.00 net of the ₱2,400.00 processing fee. Reference ${JOEL_PAYOUT_REFERENCE} (Simulated disbursement).`,
      ),
      ...base.history,
    ],
    ...overrides,
  });
}

/** The booking exceptions list row the API sends: the case summary and why it is listed. */
export function exceptionRow(
  detail: ApplicationDetail,
  createdAt: string,
  bookingException: BookingExceptionRow['bookingException'],
): BookingExceptionRow {
  return { ...summaryOf(detail, createdAt), bookingException };
}
