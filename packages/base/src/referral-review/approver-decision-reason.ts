import { ApproverDecisionKind, formatPesos, type ReviewReasonCode } from '@whitebank-lending-mvp/core';
import type { RiskGrade } from '../products/risk-grade';
import { sortedGrades } from './authority';
import { reviewReasonLabel } from './recommendation-reason';

/** What the history reason describes: the decision as stored, with amounts as decimal strings. */
export interface ApproverDecisionSummary {
  readonly decision: ApproverDecisionKind;
  /** The terms approved; null for a decline or a return. */
  readonly amount: string | null;
  readonly tenorMonths: number | null;
  readonly grade: RiskGrade | null;
  /** The authority the approval was checked against; null for a decline or a return. */
  readonly authorityMaxAmount: string | null;
  readonly authorityGrades: readonly RiskGrade[] | null;
  readonly reasonCode: ReviewReasonCode | null;
  readonly note: string | null;
}

/**
 * The history entry's reason for RECOMMENDED to APPROVED, DECLINED or REFERRED,
 * in staff words (design D1), for example "Approved ₱120,000.00 over 36 months,
 * grade C, within authority ₱1,000,000.00 (A, B, C)."
 */
export function approverDecisionReason(summary: ApproverDecisionSummary): string {
  const parts = [headline(summary)];
  if (summary.reasonCode !== null) {
    parts.push(`Reason: ${reviewReasonLabel(summary.reasonCode)} (${summary.reasonCode}).`);
  }
  if (summary.note !== null) {
    parts.push(`Note: ${summary.note}`);
  }
  return parts.join(' ');
}

function headline(summary: ApproverDecisionSummary): string {
  switch (summary.decision) {
    case ApproverDecisionKind.Approve:
      return approvalHeadline(summary);
    case ApproverDecisionKind.Decline:
      return 'Declined.';
    case ApproverDecisionKind.Return:
      return 'Returned to the loan officer for review.';
  }
}

function approvalHeadline({ amount, tenorMonths, grade, authorityMaxAmount, authorityGrades }: ApproverDecisionSummary): string {
  if (amount === null || tenorMonths === null || grade === null || authorityMaxAmount === null || authorityGrades === null) {
    throw new Error('An approval is described with its terms, grade and authority');
  }
  return `Approved ${formatPesos(amount)} over ${tenorMonths} months, grade ${grade}, within authority ${formatPesos(authorityMaxAmount)} (${sortedGrades(authorityGrades).join(', ')}).`;
}
