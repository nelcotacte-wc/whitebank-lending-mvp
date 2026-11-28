import { REVIEW_MESSAGES, type SubmitBookingRequest } from '@whitebank-lending-mvp/core';
import { Allow, IsDefined, IsInt, Min } from 'class-validator';

/**
 * POST /api/applications/:id/booking body. `version` is checked here. `destinationAccount` is only
 * allowed through: its 10 to 16 digit rule is applied by the service after the version and status
 * checks (design D3 step 3), so a stale page or a wrong status is answered before a bad destination.
 * Unknown fields are refused by the global pipe (422).
 */
export class SubmitBookingDto implements SubmitBookingRequest {
  @IsDefined({ message: REVIEW_MESSAGES.versionRequired })
  @IsInt({ message: REVIEW_MESSAGES.versionInvalid })
  @Min(1, { message: REVIEW_MESSAGES.versionInvalid })
  declare readonly version: number;

  @Allow()
  declare readonly destinationAccount: string;
}
