import { RECHECK_MESSAGES, RECHECK_SERVICES, type RecheckRequest, type SimulatedServiceKey } from '@whitebank-lending-mvp/core';
import { IsDefined, IsIn, IsInt, Min } from 'class-validator';

/**
 * POST /api/v1/applications/:id/recheck body. Both fields are required and checked here; whether the case can
 * be re-checked needs the stored case and decision, so DecisionRecheckService checks that. Unknown fields are
 * refused by the global pipe (422).
 */
export class RecheckDto implements RecheckRequest {
  @IsDefined({ message: RECHECK_MESSAGES.serviceRequired })
  @IsIn(RECHECK_SERVICES, { message: RECHECK_MESSAGES.serviceInvalid })
  declare readonly service: SimulatedServiceKey;

  @IsDefined({ message: RECHECK_MESSAGES.versionRequired })
  @IsInt({ message: RECHECK_MESSAGES.versionInvalid })
  @Min(1, { message: RECHECK_MESSAGES.versionInvalid })
  declare readonly version: number;
}
