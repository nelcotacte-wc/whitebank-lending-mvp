import { BOOKING_MESSAGES, DESTINATION_ACCOUNT_PATTERN, REVIEW_MESSAGES, type SubmitBookingRequest } from '@whitebank-lending-mvp/core';
import { IsDefined, IsInt, IsString, Matches, Min } from 'class-validator';

/**
 * POST /api/v1/applications/:id/booking body. `version` is the case version the page was rendered from.
 * `destinationAccount` is a synthetic settlement account: 10 to 16 digits and nothing else (the same
 * rule as the database CHECK on bookings). A missing, non-string or malformed value is a 422 field error
 * before any business check, and the value is not echoed back. Unknown fields are refused by the global pipe (422).
 */
export class SubmitBookingDto implements SubmitBookingRequest {
  @IsDefined({ message: REVIEW_MESSAGES.versionRequired })
  @IsInt({ message: REVIEW_MESSAGES.versionInvalid })
  @Min(1, { message: REVIEW_MESSAGES.versionInvalid })
  declare readonly version: number;

  @IsString({ message: BOOKING_MESSAGES.destinationAccountInvalid })
  @Matches(DESTINATION_ACCOUNT_PATTERN, { message: BOOKING_MESSAGES.destinationAccountInvalid })
  declare readonly destinationAccount: string;
}
