import {
  AMOUNT_PATTERN,
  DecisionOutcome,
  DecisionRecordKind,
  type FieldError,
  formatAmount,
  INPUT_MESSAGES,
  MAX_REVIEW_NOTE_LENGTH,
  type MoneyDecimal,
  NOT_APPROVABLE_TEXT,
  NotApprovableReason,
  RecommendDecision,
  type RecommendedTermsView,
  REVIEW_MESSAGES,
  type ReviewReasonCode,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import type { DecisionEvaluation, DecisionInput } from '../decisioning/engine/types';

// Pure rules for AIM-4 (design D2, S3-1, S3-2). No I/O: the service loads the
// decision record and the pinned product version and passes them in. Every
// amount goes through the money helper; nothing here compares peso values as
// JavaScript numbers.

/** The answer of `approvabilityOf`: approvable, or the reason with its staff wording. */
export type Approvability =
  | { readonly approvable: true }
  | { readonly approvable: false; readonly reason: NotApprovableReason; readonly detail: string };

/** The parts of a decision record that decide whether the case can be approved: the current decision's. */
export type ApprovabilityRecord = Pick<DecisionRecord, 'kind' | 'outcome' | 'grade' | 'serviceResults'>;

/**
 * Whether a case can be recommended or approved for an offer (S3-1), read from
 * its current decision. Not when that is a re-check that found a decline (a
 * knockout also leaves the grade empty, so this is asked first, design D8),
 * when it has no grade (no rate to price with), when the sanctions screening
 * did not run, or when the identity was not verified. The first failure
 * answers, so a bureau outage reads as "no grade" even when KYC/AML was also
 * down. A decline is always allowed and never asks this.
 */
export function approvabilityOf(record: ApprovabilityRecord): Approvability {
  if (record.kind === DecisionRecordKind.Recheck && record.outcome === DecisionOutcome.AutoDeclined) {
    return notApprovable(NotApprovableReason.RecheckDeclined);
  }
  if (record.grade === null) {
    return notApprovable(NotApprovableReason.NoGrade);
  }
  const { kycAml } = record.serviceResults as unknown as DecisionInput['services'];
  if (kycAml.status !== 'available') {
    return notApprovable(NotApprovableReason.ScreeningNotRun);
  }
  if (!kycAml.result.identityVerified) {
    return notApprovable(NotApprovableReason.IdentityNotVerified);
  }
  return { approvable: true };
}

function notApprovable(reason: NotApprovableReason): Approvability {
  return { approvable: false, reason, detail: NOT_APPROVABLE_TEXT[reason] };
}

/** The recommended terms the (current) decision stored, or null for a decision with none. */
export function recommendedTermsOf(record: Pick<DecisionRecord, 'evaluation'>): RecommendedTermsView | null {
  return (record.evaluation as unknown as Partial<DecisionEvaluation>).recommendedTerms ?? null;
}

/** What a loan officer sent, after the DTO has checked types and formats. Absent and null both mean "not sent". */
export interface RecommendationInput {
  readonly decision: RecommendDecision;
  readonly amount?: string | null;
  readonly tenorMonths?: number | null;
  readonly reasonCode?: ReviewReasonCode | null;
  readonly note?: string | null;
}

/** The product version limits the case is pinned to. */
export interface RecommendationProductLimits {
  readonly minAmount: MoneyDecimal;
  readonly maxAmount: MoneyDecimal;
  readonly minTenorMonths: number;
  readonly maxTenorMonths: number;
}

/** What a recommendation is checked against. */
export interface RecommendationContext {
  readonly product: RecommendationProductLimits;
  /** The amount the applicant asked for. */
  readonly requestedAmount: MoneyDecimal;
  /** The current decision's recommended terms; null for none. */
  readonly recommendedTerms: Pick<RecommendedTermsView, 'amount' | 'tenorMonths'> | null;
}

/**
 * The override rule, the counter-offer bounds and "equal to the recommended
 * terms" (design D2, S3-2). Returns every field error, or an empty list.
 *
 * - Approve and decline send no terms (the service copies the recommended
 *   terms for an approval).
 * - A counter-offer sends an amount and tenor inside the product limits, no
 *   more than the requested amount, and not equal to the recommended terms.
 * - A counter-offer or a decline needs a reason code and a note of 1 to 1000
 *   characters after trimming; an approval may carry both.
 */
export function validateRecommendation(input: RecommendationInput, context: RecommendationContext): FieldError[] {
  const errors: FieldError[] = [];

  if (input.decision === RecommendDecision.CounterOffer) {
    errors.push(...counterOfferTermErrors(input, context));
  } else {
    if (input.amount !== undefined && input.amount !== null) {
      errors.push({ field: 'amount', message: REVIEW_MESSAGES.termsOnlyForCounterOffer });
    }
    if (input.tenorMonths !== undefined && input.tenorMonths !== null) {
      errors.push({ field: 'tenorMonths', message: REVIEW_MESSAGES.termsOnlyForCounterOffer });
    }
  }
  errors.push(...reasonErrors(input));
  return errors;
}

function counterOfferTermErrors(input: RecommendationInput, context: RecommendationContext): FieldError[] {
  const { product } = context;
  const errors: FieldError[] = [];
  let amount: MoneyDecimal | null = null;
  let amountOk = false;

  if (input.amount === undefined || input.amount === null) {
    errors.push({ field: 'amount', message: REVIEW_MESSAGES.counterOfferAmountRequired });
  } else if (!AMOUNT_PATTERN.test(input.amount)) {
    errors.push({ field: 'amount', message: INPUT_MESSAGES.amountInvalid });
  } else {
    amount = toDecimal(input.amount);
    if (amount.lessThan(product.minAmount) || amount.greaterThan(product.maxAmount)) {
      errors.push({
        field: 'amount',
        message: INPUT_MESSAGES.amountOutOfRange(formatAmount(product.minAmount), formatAmount(product.maxAmount)),
      });
    } else if (amount.greaterThan(context.requestedAmount)) {
      errors.push({
        field: 'amount',
        message: REVIEW_MESSAGES.counterOfferAboveRequest(formatAmount(context.requestedAmount)),
      });
    } else {
      amountOk = true;
    }
  }

  let tenorOk = false;
  if (input.tenorMonths === undefined || input.tenorMonths === null) {
    errors.push({ field: 'tenorMonths', message: REVIEW_MESSAGES.counterOfferTenorRequired });
  } else if (input.tenorMonths < product.minTenorMonths || input.tenorMonths > product.maxTenorMonths) {
    errors.push({
      field: 'tenorMonths',
      message: INPUT_MESSAGES.tenorOutOfRange(product.minTenorMonths, product.maxTenorMonths),
    });
  } else {
    tenorOk = true;
  }

  const recommended = context.recommendedTerms;
  if (
    amountOk &&
    tenorOk &&
    amount !== null &&
    recommended !== null &&
    recommended.amount !== null &&
    amount.equals(toDecimal(recommended.amount)) &&
    input.tenorMonths === recommended.tenorMonths
  ) {
    errors.push({ field: 'decision', message: REVIEW_MESSAGES.counterOfferEqualsRecommended });
  }
  return errors;
}

function reasonErrors(input: RecommendationInput): FieldError[] {
  const errors: FieldError[] = [];
  const note = trimmedNote(input.note);
  const isOverride = input.decision !== RecommendDecision.Approve;

  if (isOverride && (input.reasonCode === undefined || input.reasonCode === null)) {
    errors.push({ field: 'reasonCode', message: REVIEW_MESSAGES.overrideReasonRequired });
  }
  if (isOverride && note === null) {
    errors.push({ field: 'note', message: REVIEW_MESSAGES.overrideReasonRequired });
  }
  if (note !== null && note.length > MAX_REVIEW_NOTE_LENGTH) {
    errors.push({ field: 'note', message: REVIEW_MESSAGES.noteTooLong });
  }
  return errors;
}

/** The note without surrounding spaces, or null when none was sent or it is only spaces. */
export function trimmedNote(note: string | null | undefined): string | null {
  const trimmed = note?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}
