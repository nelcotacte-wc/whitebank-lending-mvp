import {
  type AcceptanceView,
  APPLICATION_STATUS_LABELS,
  type ApplicationDetail,
  type ApplicationFormOptions,
  type ApplicationSummary,
  type CaseEventView,
  type ConsentView,
  type ConsoleHome,
  type DecisionOutcome,
  type DecisionView,
  type OfferView,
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
  actions: { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false },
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
