import {
  ApproverDecisionKind,
  AuthorityExceededError,
  type FieldError,
  MAX_REVIEW_NOTE_LENGTH,
  type MoneyDecimal,
  NOT_APPROVABLE_TEXT,
  NotApprovableError,
  NotApprovableReason,
  RecommendDecision,
  REVIEW_MESSAGES,
  type ReviewReasonCode,
  SelfApprovalNotAllowedError,
} from '@whitebank-lending-mvp/core';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import { approvabilityOf, trimmedNote } from './approvability';
import { type AuthorityLimits, authorityCovers } from './authority';

// Pure rules for AIM-5 (design D3). No I/O: the service and the transition
// guards read the rows and pass them in, so both apply the same rules.

/** What an approver sent, after the DTO has checked types and formats. Absent and null both mean "not sent". */
export interface ApproverDecisionInput {
  readonly decision: ApproverDecisionKind;
  readonly reasonCode?: ReviewReasonCode | null;
  readonly note?: string | null;
}

/**
 * The reason and note rules (design D3): a decline needs a reason code and a
 * note, a return needs a note, an approval may carry a note; a reason code
 * belongs to a decline only; no note is longer than 1000 characters after
 * trimming. Returns every field error, or an empty list.
 */
export function validateApproverDecision(input: ApproverDecisionInput): FieldError[] {
  const errors: FieldError[] = [];
  const note = trimmedNote(input.note);
  const hasReasonCode = input.reasonCode !== undefined && input.reasonCode !== null;

  if (input.decision === ApproverDecisionKind.Decline && !hasReasonCode) {
    errors.push({ field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeRequired });
  }
  if (input.decision !== ApproverDecisionKind.Decline && hasReasonCode) {
    errors.push({ field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeOnlyForDecline });
  }
  if (input.decision !== ApproverDecisionKind.Approve && note === null) {
    errors.push({ field: 'note', message: REVIEW_MESSAGES.noteRequired });
  }
  if (note !== null && note.length > MAX_REVIEW_NOTE_LENGTH) {
    errors.push({ field: 'note', message: REVIEW_MESSAGES.noteTooLong });
  }
  return errors;
}

/** The rows a decision is checked against, all read in the transaction that makes it. */
export interface DecisionBasis {
  /** The application's newest recommendation. */
  readonly recommendation: {
    readonly decision: RecommendDecision;
    readonly recommenderId: string;
    readonly amount: MoneyDecimal | null;
  };
  readonly record: Pick<DecisionRecord, 'grade' | 'serviceResults'>;
  /** The approver's own authority row, or null when none is recorded. */
  readonly authority: AuthorityLimits | null;
}

/**
 * The checks after status and version, in the order of design D3: the
 * recommender may not decide (all three decisions, 403), then for an approval
 * only: the recommendation is not a decline (409), the case is still
 * approvable (409, defence in depth) and the authority covers the amount and
 * the grade (403). The first failure answers.
 *
 * @throws SelfApprovalNotAllowedError (403) when the approver made the recommendation.
 * @throws NotApprovableError (409) when approving a decline recommendation or a case that is no longer approvable.
 * @throws AuthorityExceededError (403) when the authority does not cover the amount and grade.
 */
export function checkApproverDecision(kind: ApproverDecisionKind, basis: DecisionBasis, approverId: string): void {
  if (basis.recommendation.recommenderId === approverId) {
    throw new SelfApprovalNotAllowedError();
  }
  if (kind !== ApproverDecisionKind.Approve) {
    return;
  }
  if (basis.recommendation.decision === RecommendDecision.Decline) {
    throw new NotApprovableError(NOT_APPROVABLE_TEXT[NotApprovableReason.RecommendedDecline]);
  }
  const verdict = approvabilityOf(basis.record);
  if (!verdict.approvable) {
    throw new NotApprovableError(verdict.detail);
  }
  const { amount } = basis.recommendation;
  const grade = basis.record.grade;
  if (amount === null || grade === null) {
    // A recommendation that is not a decline always has terms, and approvabilityOf has just ruled out no grade.
    throw new Error('An approvable recommendation has no terms or grade');
  }
  const covers = authorityCovers(basis.authority, amount, grade);
  if (!covers.covers) {
    throw new AuthorityExceededError(covers.detail);
  }
}
