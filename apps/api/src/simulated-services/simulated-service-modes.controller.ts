import { Body, Controller, Get, HttpCode, HttpStatus, Param, Put, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ChangeSimulatedServiceModeDto, SimulatedServiceModesService } from '@whitebank-lending-mvp/base';
import {
  Access,
  Console,
  CurrentPrincipal,
  type Principal,
  Role,
  type SimulatedServiceModeChangesView,
  type SimulatedServiceModesView,
  type SimulatedServiceModeView,
} from '@whitebank-lending-mvp/core';
import { ModeChangeThrottlerGuard } from './mode-change-throttler.guard';

/**
 * The admin console's switch for the simulated services' modes (AIM-9, ADR-006). Tenant administrator only:
 * the role is checked by the class-level rule, and the tenant of every read and write comes from the session.
 */
@ApiTags('simulated-services')
@ApiBearerAuth()
@Controller('admin/simulated-services')
@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })
@ApiUnauthorizedResponse({ description: 'No session, or the session is not valid (AUTHENTICATION_REQUIRED, SESSION_INVALID).' })
@ApiForbiddenResponse({ description: 'The role may not use the admin console (ROLE_NOT_ALLOWED).' })
export class SimulatedServiceModesController {
  constructor(private readonly modes: SimulatedServiceModesService) {}

  /** Every simulated service with its live mode, the mode it starts with and the modes it offers. Always labelled simulated. */
  @Get()
  @ApiOkResponse({ description: 'The five simulated services, each with `simulated: true`, its mode and its latest recorded change.' })
  list(@CurrentPrincipal() principal: Principal): Promise<SimulatedServiceModesView> {
    return this.modes.list(principal);
  }

  /** The recorded mode changes of the caller's tenant, newest first. */
  @Get('mode-changes')
  @ApiOkResponse({ description: 'The newest recorded changes for the tenant: who, when, from and to.' })
  async listChanges(@CurrentPrincipal() principal: Principal): Promise<SimulatedServiceModeChangesView> {
    return { changes: await this.modes.listChanges(principal) };
  }

  /**
   * Sets one service to a mode it offers. The change is recorded before it takes effect. Setting the mode the
   * service already has records nothing.
   */
  @Put(':service/mode')
  @UseGuards(ModeChangeThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'The service with its new mode.' })
  @ApiNotFoundResponse({ description: 'There is no simulated service with this name (NOT_FOUND).' })
  @ApiTooManyRequestsResponse({
    description: 'The administrator sent more than 10 changes in 60 seconds (TOO_MANY_MODE_CHANGES), with a Retry-After header.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'The mode is missing or unknown, the service does not offer it, or the body has other fields (VALIDATION_FAILED, field `mode`).',
  })
  change(
    @CurrentPrincipal() principal: Principal,
    @Param('service') service: string,
    @Body() body: ChangeSimulatedServiceModeDto,
  ): Promise<SimulatedServiceModeView> {
    return this.modes.change(principal, service, body.mode);
  }
}
