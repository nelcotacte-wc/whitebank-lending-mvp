import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { AdminReadService } from '@whitebank-lending-mvp/base';
import { Access, type AdminCreditPolicyView, Console, CurrentPrincipal, type Principal, Role } from '@whitebank-lending-mvp/core';

/**
 * The admin console's read-only credit policy (AIM-35): the newest product, rule set and scorecard, which is
 * what a new decision uses. Tenant administrator only. There is no other method on this path.
 */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin/credit-policy')
@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })
@ApiUnauthorizedResponse({ description: 'No session, or the session is not valid (AUTHENTICATION_REQUIRED, SESSION_INVALID).' })
@ApiForbiddenResponse({ description: 'The role may not use the admin console (ROLE_NOT_ALLOWED).' })
export class AdminCreditPolicyController {
  constructor(private readonly admin: AdminReadService) {}

  /** The product, rule set and scorecard in force, with money and rates as exact decimal strings. */
  @Get()
  @ApiOkResponse({ description: 'The newest product, rule set and scorecard, as `{ product, ruleSet, scorecard }`.' })
  read(@CurrentPrincipal() principal: Principal): Promise<AdminCreditPolicyView> {
    return this.admin.creditPolicy(principal);
  }
}
