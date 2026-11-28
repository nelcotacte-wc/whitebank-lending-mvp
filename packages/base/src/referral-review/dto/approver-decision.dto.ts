import {
  APPROVER_DECISION_KINDS,
  type ApproverDecisionKind,
  type ApproverDecisionRequest,
  REVIEW_MESSAGES,
  REVIEW_REASON_CODES,
  type ReviewReasonCode,
} from '@whitebank-lending-mvp/core';
import { IsDefined, IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';

/**
 * POST /api/v1/applications/:id/approval-decision body. Types and formats are
 * checked here; the reason and note rules per decision are checked by
 * ApproverDecisionService. There is no amount or tenor: the approver can't
 * change the terms, and the global pipe refuses unknown fields (422).
 * `@IsOptional` lets an absent or null field through, so the service reads
 * both as "not sent".
 */
export class ApproverDecisionDto implements ApproverDecisionRequest {
  @IsDefined({ message: REVIEW_MESSAGES.versionRequired })
  @IsInt({ message: REVIEW_MESSAGES.versionInvalid })
  @Min(1, { message: REVIEW_MESSAGES.versionInvalid })
  declare readonly version: number;

  @IsDefined({ message: REVIEW_MESSAGES.decisionRequired })
  @IsIn(APPROVER_DECISION_KINDS, { message: REVIEW_MESSAGES.decisionInvalid })
  declare readonly decision: ApproverDecisionKind;

  @IsOptional()
  @IsIn(REVIEW_REASON_CODES, { message: REVIEW_MESSAGES.reasonCodeUnknown })
  declare readonly reasonCode?: ReviewReasonCode;

  @IsOptional()
  @IsString({ message: REVIEW_MESSAGES.noteRequired })
  declare readonly note?: string;
}
