import type { CreditBureauReport, KycAmlResult } from '@whitebank-lending-mvp/contracts';
import {
  type ApplicationApplicantView,
  type ApplicationDetail,
  type ApplicationSummary,
  type CaseEventActorView,
  type CaseEventChangesView,
  type CaseEventView,
  type ConsentView,
  type DecisionView,
  formatAmount,
  type ReasonInstance,
  renderReason,
  ROLE_LABELS,
  type ServiceResultView,
  type VersionsView,
} from '@whitebank-lending-mvp/core';
import type { Applicant } from '../applicants/applicant.entity';
import type { CaseEvent } from '../application-lifecycle/case-event.entity';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import type { DecisionEvaluation, DecisionInput, StoredDecision, Unavailable } from '../decisioning/engine/types';
import type { LoanProduct } from '../products/loan-product.entity';
import type { RuleSet } from '../rule-sets/rule-set.entity';
import type { Scorecard } from '../scorecards/scorecard.entity';
import type { ApplicationConsent } from './application-consent.entity';
import type { Application } from './application.entity';

// Pure mapping from stored rows to the API views of packages/core (design D7).
// No I/O, so the wording and the actor rule are unit-tested without a database.

/** Shown for history entries the system made (the automated decision). */
export const SYSTEM_ACTOR: CaseEventActorView = {
  kind: 'system',
  displayName: 'System (automated decision)',
  roleLabel: 'System',
};

/** Shown when a staff user's name cannot be found. Staff users are never deleted, so this is a safeguard. */
export const UNKNOWN_STAFF_NAME = 'Unknown staff user';

const BUREAU_SERVICE_NAME = 'Credit bureau';
const KYC_AML_SERVICE_NAME = 'KYC/AML screening';

export function productLabel(product: Pick<LoanProduct, 'name' | 'version'>): string {
  return `${product.name} v${product.version}`;
}

export function versionsOf(
  product: Pick<LoanProduct, 'name' | 'version'>,
  ruleSet: Pick<RuleSet, 'version'>,
  scorecard: Pick<Scorecard, 'version'>,
  engineVersion: string,
): VersionsView {
  return { product: productLabel(product), ruleSet: ruleSet.version, scorecard: scorecard.version, engine: engineVersion };
}

/** The jsonb columns of a decision record, read as the shapes the engine wrote. */
function storedParts(record: DecisionRecord): {
  inputs: StoredDecision['inputs'];
  services: DecisionInput['services'];
  evaluation: DecisionEvaluation;
} {
  return {
    inputs: record.inputs as unknown as StoredDecision['inputs'],
    services: record.serviceResults as unknown as DecisionInput['services'],
    evaluation: record.evaluation as unknown as DecisionEvaluation,
  };
}

function bureauView(outcome: DecisionInput['services']['creditBureau']): ServiceResultView {
  if (outcome.status === 'unavailable') {
    return unavailableView('credit_bureau', BUREAU_SERVICE_NAME, outcome);
  }
  const report: CreditBureauReport = outcome.result;
  return {
    service: 'credit_bureau',
    serviceName: BUREAU_SERVICE_NAME,
    simulated: true,
    provider: report.provider,
    availability: 'available',
    cause: null,
    reference: report.reference,
    details: {
      fileDepth: report.fileDepth,
      tradeLines: report.tradeLines,
      creditHistoryYears: report.creditHistoryYears,
      existingDefault: report.existingDefault,
      recentMissedPayment: report.recentMissedPayment,
      monthlyObligations: report.monthlyObligations,
    },
    at: report.producedAt,
  };
}

function kycAmlView(outcome: DecisionInput['services']['kycAml']): ServiceResultView {
  if (outcome.status === 'unavailable') {
    return unavailableView('kyc_aml', KYC_AML_SERVICE_NAME, outcome);
  }
  const result: KycAmlResult = outcome.result;
  return {
    service: 'kyc_aml',
    serviceName: KYC_AML_SERVICE_NAME,
    simulated: true,
    provider: result.provider,
    availability: 'available',
    cause: null,
    reference: result.reference,
    details: {
      identityVerified: result.identityVerified,
      sanctionsMatch: result.sanctionsMatch !== null,
      sanctionsList: result.sanctionsMatch?.list ?? null,
      sanctionsEntry: result.sanctionsMatch?.entryName ?? null,
    },
    at: result.producedAt,
  };
}

/** A failed call is stored with its cause, its simulated provider and the time it failed (design D5). */
function unavailableView(service: ServiceResultView['service'], serviceName: string, outcome: Unavailable): ServiceResultView {
  return {
    service,
    serviceName,
    simulated: true,
    provider: outcome.provider,
    availability: 'unavailable',
    cause: outcome.cause,
    reference: null,
    details: {},
    at: outcome.at,
  };
}

export function toDecisionView(
  record: DecisionRecord,
  product: Pick<LoanProduct, 'name' | 'version'>,
  ruleSet: Pick<RuleSet, 'version'>,
  scorecard: Pick<Scorecard, 'version'>,
): DecisionView {
  const { inputs, services, evaluation } = storedParts(record);
  const recordedAt = record.recordedAt.toISOString();
  return {
    outcome: record.outcome,
    score: record.score,
    grade: record.grade,
    reasons: evaluation.reasons.map((reason: ReasonInstance) => ({ code: reason.code, text: renderReason(reason) })),
    recommendedTerms: evaluation.recommendedTerms,
    inputs,
    services: [bureauView(services.creditBureau), kycAmlView(services.kycAml)],
    derived: evaluation.derived,
    rules: evaluation.rules,
    scoreBreakdown: evaluation.scoreBreakdown,
    versions: versionsOf(product, ruleSet, scorecard, record.engineVersion),
    recordedAt,
  };
}

/** The stored decision as replay reads it. */
export function toStoredDecision(record: DecisionRecord, versions: VersionsView): StoredDecision {
  const { inputs, services, evaluation } = storedParts(record);
  return {
    engineVersion: record.engineVersion,
    outcome: record.outcome,
    score: record.score,
    grade: record.grade,
    reasonCodes: record.reasonCodes,
    inputs,
    serviceResults: services,
    evaluation: { recommendedTerms: evaluation.recommendedTerms },
    versions,
  };
}

/** Text of the first reason, or null for a decision with none. */
export function firstReasonText(record: Pick<DecisionRecord, 'evaluation'>): string | null {
  const reasons = (record.evaluation as unknown as Partial<DecisionEvaluation>).reasons ?? [];
  const [first] = reasons;
  return first ? renderReason(first) : null;
}

type ChangeValue = string | number | null;

function changeValue(value: unknown): ChangeValue {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  return typeof value === 'boolean' ? String(value) : JSON.stringify(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function valuesOf(source: unknown): Record<string, ChangeValue> {
  return isRecord(source) ? Object.fromEntries(Object.entries(source).map(([key, value]) => [key, changeValue(value)])) : {};
}

/** History entries store what a move changed as `{ before: {...}, after: {...} }`; anything else reads as no changes. */
export function toChangesView(changes: unknown): CaseEventChangesView {
  if (!isRecord(changes)) {
    return { before: {}, after: {} };
  }
  return { before: valuesOf(changes.before), after: valuesOf(changes.after) };
}

/** System rows have no user and no role; staff rows read the user's name and role label (design D7). */
export function toCaseEventView(event: CaseEvent, staffNames: ReadonlyMap<string, string>): CaseEventView {
  const actor: CaseEventActorView =
    event.actorType === 'system' || event.actorRole === null
      ? SYSTEM_ACTOR
      : {
          kind: 'staff',
          displayName: (event.actorUserId ? staffNames.get(event.actorUserId) : undefined) ?? UNKNOWN_STAFF_NAME,
          roleLabel: ROLE_LABELS[event.actorRole],
        };
  return {
    sequence: event.sequence,
    occurredAt: event.occurredAt.toISOString(),
    actor,
    fromStatus: event.fromStatus,
    toStatus: event.toStatus,
    reason: event.reason,
    changes: toChangesView(event.changes),
  };
}

export function toConsentView(consent: ApplicationConsent, staffNames: ReadonlyMap<string, string>): ConsentView {
  return {
    type: consent.consentType,
    textVersion: consent.textVersion,
    channel: consent.channel,
    givenAt: consent.givenAt.toISOString(),
    recordedBy: staffNames.get(consent.recordedBy) ?? UNKNOWN_STAFF_NAME,
  };
}

export function toSummary(
  application: Application,
  applicant: Pick<Applicant, 'fullName' | 'customerRef'>,
  decision: Pick<DecisionRecord, 'grade' | 'evaluation'> | undefined,
): ApplicationSummary {
  return {
    id: application.id,
    reference: application.reference,
    applicantName: applicant.fullName,
    customerReference: applicant.customerRef,
    amount: formatAmount(application.amount),
    tenorMonths: application.tenorMonths,
    status: application.status,
    grade: decision?.grade ?? null,
    firstReason: decision ? firstReasonText(decision) : null,
    createdAt: application.createdAt.toISOString(),
  };
}

export function toDetail(parts: {
  readonly application: Application;
  readonly applicant: Pick<Applicant, 'id' | 'fullName' | 'customerRef'>;
  readonly decision: DecisionView;
  readonly consents: readonly ConsentView[];
  /** Oldest first, as the repository returns them; the detail lists them newest first. */
  readonly events: readonly CaseEventView[];
  readonly productLabel: string;
}): ApplicationDetail {
  const { application, applicant } = parts;
  const applicantView: ApplicationApplicantView = {
    id: applicant.id,
    displayName: applicant.fullName,
    customerReference: applicant.customerRef,
    ageYears: parts.decision.inputs.ageYears,
  };
  return {
    id: application.id,
    reference: application.reference,
    status: application.status,
    version: application.version,
    applicant: applicantView,
    productLabel: parts.productLabel,
    amount: formatAmount(application.amount),
    tenorMonths: application.tenorMonths,
    declaredMonthlyIncome: formatAmount(application.declaredMonthlyIncome),
    verifiedMonthlyIncome: formatAmount(application.verifiedMonthlyIncome),
    consents: parts.consents,
    decision: parts.decision,
    history: [...parts.events].sort((a, b) => b.sequence - a.sequence),
    createdAt: application.createdAt.toISOString(),
  };
}
