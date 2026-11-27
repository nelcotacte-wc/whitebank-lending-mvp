import { Role } from '@whitebank-lending-mvp/core';
import { EmploymentType } from '../applicants/employment-type';
import { RiskGrade } from '../products/risk-grade';
import type { RuleSetDefinition } from '../rule-sets/rule-set-definition';
import type { ScorecardDefinition } from '../scorecards/scorecard-definition';
import { SEED_IDS } from './seed-ids';

/*
 * Synthetic reference data (mvp-definition §3, prototype-analysis §2–4).
 * Data only: no I/O. Names are the challenge's synthetic personas; emails use
 * the reserved .test domain; customer references start with SYN-. Amounts and
 * rates are decimal strings (ADR-001 R3).
 */

const tenantId = SEED_IDS.tenant;

export const SEED_TENANT = { id: tenantId, code: 'whitebank', name: 'WhiteBank' } as const;

export interface SeedStaffUser {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: Role;
}

export const SEED_STAFF: readonly SeedStaffUser[] = [
  { id: SEED_IDS.staff.paoloTan, email: 'paolo.tan@whitebank.test', displayName: 'Paolo Tan', role: Role.LoanOfficer },
  { id: SEED_IDS.staff.rinaAquino, email: 'rina.aquino@whitebank.test', displayName: 'Rina Aquino', role: Role.Approver },
  { id: SEED_IDS.staff.benCastro, email: 'ben.castro@whitebank.test', displayName: 'Ben Castro', role: Role.Approver },
  {
    id: SEED_IDS.staff.marcoBautista,
    email: 'marco.bautista@whitebank.test',
    displayName: 'Marco Bautista',
    role: Role.LoanOperations,
  },
  {
    id: SEED_IDS.staff.ellaReyes,
    email: 'ella.reyes@whitebank.test',
    displayName: 'Ella Reyes',
    role: Role.LoanOperationsSupervisor,
  },
  {
    id: SEED_IDS.staff.leoSantiago,
    email: 'leo.santiago@whitebank.test',
    displayName: 'Leo Santiago',
    role: Role.TenantAdmin,
  },
];

/** Ben Castro's grades A–C are assumption A-22; mvp-definition gives only his amount. */
export const SEED_APPROVAL_AUTHORITIES = [
  {
    id: SEED_IDS.approvalAuthorities.rinaAquino,
    staffUserId: SEED_IDS.staff.rinaAquino,
    maxAmount: '1000000.00',
    grades: [RiskGrade.A, RiskGrade.B, RiskGrade.C],
  },
  {
    id: SEED_IDS.approvalAuthorities.benCastro,
    staffUserId: SEED_IDS.staff.benCastro,
    maxAmount: '250000.00',
    grades: [RiskGrade.A, RiskGrade.B, RiskGrade.C],
  },
] as const;

/** Dates of birth and employment are synthetic and keep everyone inside the 21–65 age rule. */
export const SEED_APPLICANTS = [
  {
    id: SEED_IDS.applicants.mariaSantos,
    customerRef: 'SYN-0001',
    fullName: 'Maria Santos',
    dateOfBirth: '1990-04-12',
    employmentType: EmploymentType.Employed,
    employerName: 'Synthetic Logistics Inc.',
  },
  {
    id: SEED_IDS.applicants.joelReyes,
    customerRef: 'SYN-0002',
    fullName: 'Joel Reyes',
    dateOfBirth: '1996-08-03',
    employmentType: EmploymentType.Employed,
    employerName: 'Synthetic Retail Corp.',
  },
  {
    id: SEED_IDS.applicants.ramonCruz,
    customerRef: 'SYN-0003',
    fullName: 'Ramon Cruz',
    dateOfBirth: '1982-01-25',
    employmentType: EmploymentType.SelfEmployed,
    employerName: null,
  },
  {
    id: SEED_IDS.applicants.lizaNavarro,
    customerRef: 'SYN-0004',
    fullName: 'Liza Navarro',
    dateOfBirth: '1988-11-30',
    employmentType: EmploymentType.Employed,
    employerName: 'Synthetic Outsourcing Services',
  },
  {
    id: SEED_IDS.applicants.nicoVillareal,
    customerRef: 'SYN-0005',
    fullName: 'Nico Villareal',
    dateOfBirth: '1979-06-17',
    employmentType: EmploymentType.Employed,
    employerName: 'Synthetic Manufacturing Co.',
  },
  {
    id: SEED_IDS.applicants.rafaelGomez,
    customerRef: 'SYN-0006',
    fullName: 'Rafael Gomez',
    dateOfBirth: '1975-09-09',
    employmentType: EmploymentType.SelfEmployed,
    employerName: null,
  },
] as const;

export const SEED_PERSONAL_LOAN_V1 = {
  id: SEED_IDS.personalLoanV1,
  code: 'PL',
  version: 1,
  name: 'Personal loan',
  minAmount: '20000.00',
  maxAmount: '500000.00',
  autoApprovalLimit: '300000.00',
  minTenorMonths: 6,
  maxTenorMonths: 36,
  processingFeeRate: '2.0000',
} as const;

/** Monthly add-on rate in percent, by grade. */
export const SEED_PERSONAL_LOAN_V1_RATES = [
  { grade: RiskGrade.A, monthlyAddOnRate: '1.2000' },
  { grade: RiskGrade.B, monthlyAddOnRate: '1.4000' },
  { grade: RiskGrade.C, monthlyAddOnRate: '1.6000' },
  { grade: RiskGrade.D, monthlyAddOnRate: '1.8000' },
  { grade: RiskGrade.E, monthlyAddOnRate: '2.0000' },
] as const;

export const SEED_RULE_SET_V1_DEFINITION: RuleSetDefinition = {
  knockouts: [{ id: 'age', minAge: 21, maxAge: 65 }, { id: 'sanctions' }, { id: 'existing_default' }],
  referralTriggers: [
    { id: 'dti', maxRatio: '0.40' },
    { id: 'income_mismatch', maxVariance: '0.15' },
    { id: 'thin_file' },
    { id: 'above_auto_limit' },
    { id: 'refer_band' },
  ],
  bands: { approveMinScore: 700, referMinScore: 600 },
  grades: [
    { grade: RiskGrade.A, minScore: 740 },
    { grade: RiskGrade.B, minScore: 700 },
    { grade: RiskGrade.C, minScore: 600 },
    { grade: RiskGrade.D, minScore: 560 },
    { grade: RiskGrade.E, minScore: 0 },
  ],
};

export const SEED_RULE_SET_V1 = {
  id: SEED_IDS.ruleSetV1,
  loanProductId: SEED_IDS.personalLoanV1,
  version: 'v1',
  definition: SEED_RULE_SET_V1_DEFINITION,
} as const;

/**
 * Our own points (assumption A-25): the prototype's characteristics and file
 * and DTI values, with the base (552) and the per-year points (10) tuned so
 * Maria Santos scores 742 and Joel Reyes 612 (design D4).
 */
export const SEED_SCORECARD_V1_DEFINITION: ScorecardDefinition = {
  basePoints: 552,
  creditHistory: { pointsPerYear: 10, maxYears: 8 },
  fileDepth: { full: 45, thin: 5, none: -10 },
  debtToIncome: [
    { below: '0.25', points: 45 },
    { below: '0.35', points: 25 },
    { below: '0.45', points: 0 },
    { below: null, points: -35 },
  ],
  employment: { employed: 30, self_employed: 0 },
  recentMissedPayment: { yes: -40, no: 0 },
  recommendedAmount: { incomeMultiple: '4', roundDownTo: '10000.00' },
};

export const SEED_SCORECARD_V1 = {
  id: SEED_IDS.scorecardV1,
  loanProductId: SEED_IDS.personalLoanV1,
  version: 'v1',
  definition: SEED_SCORECARD_V1_DEFINITION,
} as const;
