import {
  AMOUNT_PATTERN,
  INPUT_MESSAGES,
  RECOMMEND_DECISIONS,
  type RecommendDecision,
  type RecommendRequest,
  REVIEW_MESSAGES,
  REVIEW_REASON_CODES,
  type ReviewReasonCode,
} from '@whitebank-lending-mvp/core';
import { IsDefined, IsIn, IsInt, IsOptional, IsString, Matches, Min } from 'class-validator';

/**
 * POST /api/v1/applications/:id/recommendation body. Types and formats are
 * checked here; the override rule, the counter-offer bounds and the
 * approvability need the stored case and product, so RecommendationService
 * checks them. `@IsOptional` lets an absent or null field through, so the
 * service reads both as "not sent". Unknown fields are refused by the global
 * pipe (422).
 */
export class RecommendDto implements RecommendRequest {
  @IsDefined({ message: REVIEW_MESSAGES.versionRequired })
  @IsInt({ message: REVIEW_MESSAGES.versionInvalid })
  @Min(1, { message: REVIEW_MESSAGES.versionInvalid })
  declare readonly version: number;

  @IsDefined({ message: REVIEW_MESSAGES.decisionRequired })
  @IsIn(RECOMMEND_DECISIONS, { message: REVIEW_MESSAGES.decisionInvalid })
  declare readonly decision: RecommendDecision;

  @IsOptional()
  @IsString({ message: INPUT_MESSAGES.amountInvalid })
  @Matches(AMOUNT_PATTERN, { message: INPUT_MESSAGES.amountInvalid })
  declare readonly amount?: string;

  @IsOptional()
  @IsInt({ message: INPUT_MESSAGES.tenorInvalid })
  declare readonly tenorMonths?: number;

  @IsOptional()
  @IsIn(REVIEW_REASON_CODES, { message: REVIEW_MESSAGES.reasonCodeUnknown })
  declare readonly reasonCode?: ReviewReasonCode;

  @IsOptional()
  @IsString({ message: REVIEW_MESSAGES.noteRequired })
  declare readonly note?: string;
}
