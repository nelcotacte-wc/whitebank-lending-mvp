import { type BookingActionRequest, REVIEW_MESSAGES } from '@whitebank-lending-mvp/core';
import { IsDefined, IsInt, Min } from 'class-validator';

/**
 * Body of the booking check (POST /api/v1/applications/:id/booking/check), and of the retries that follow
 * it: only the case `version` the page was rendered from. Unknown fields are refused by the global pipe (422).
 */
export class BookingActionDto implements BookingActionRequest {
  @IsDefined({ message: REVIEW_MESSAGES.versionRequired })
  @IsInt({ message: REVIEW_MESSAGES.versionInvalid })
  @Min(1, { message: REVIEW_MESSAGES.versionInvalid })
  declare readonly version: number;
}
