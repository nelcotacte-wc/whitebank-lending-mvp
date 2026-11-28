import { type AcceptOfferRequest, REVIEW_MESSAGES } from '@whitebank-lending-mvp/core';
import { Equals, IsDefined, IsInt, Min } from 'class-validator';

/**
 * POST /api/v1/applications/:id/offer-acceptance body. `borrowerAccepted` must be exactly true: false,
 * missing or any other value is a 422 field error, so the e-signature service is never asked.
 * Unknown fields are refused by the global pipe (422).
 */
export class AcceptOfferDto implements AcceptOfferRequest {
  @IsDefined({ message: REVIEW_MESSAGES.versionRequired })
  @IsInt({ message: REVIEW_MESSAGES.versionInvalid })
  @Min(1, { message: REVIEW_MESSAGES.versionInvalid })
  declare readonly version: number;

  @IsDefined({ message: REVIEW_MESSAGES.borrowerAcceptedRequired })
  @Equals(true, { message: REVIEW_MESSAGES.borrowerAcceptedRequired })
  declare readonly borrowerAccepted: true;
}
