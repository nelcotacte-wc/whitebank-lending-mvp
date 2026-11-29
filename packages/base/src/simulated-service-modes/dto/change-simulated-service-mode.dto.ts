import {
  type ChangeSimulatedServiceModeRequest,
  SIMULATED_SERVICE_MODE_NAMES,
  type SimulatedServiceModeName,
} from '@whitebank-lending-mvp/core';
import { IsDefined, IsIn } from 'class-validator';

export const SIMULATED_SERVICE_MODE_MESSAGES = {
  modeRequired: 'Choose a mode.',
  modeInvalid: 'Choose normal, outage, timeout or timeout after commit.',
} as const;

/**
 * PUT /api/v1/admin/simulated-services/:service/mode body. A missing or unknown mode is a 422 field error;
 * unknown fields are refused by the global pipe (422). Whether one service offers the mode is checked against the path.
 */
export class ChangeSimulatedServiceModeDto implements ChangeSimulatedServiceModeRequest {
  @IsDefined({ message: SIMULATED_SERVICE_MODE_MESSAGES.modeRequired })
  @IsIn(SIMULATED_SERVICE_MODE_NAMES, { message: SIMULATED_SERVICE_MODE_MESSAGES.modeInvalid })
  declare readonly mode: SimulatedServiceModeName;
}
