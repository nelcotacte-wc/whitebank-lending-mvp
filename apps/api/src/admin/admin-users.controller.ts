import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { AdminReadService } from '@whitebank-lending-mvp/base';
import { Access, type AdminUsersView, Console, CurrentPrincipal, type Principal, Role } from '@whitebank-lending-mvp/core';

/**
 * The admin console's read-only staff list (AIM-35). Tenant administrator only, for the caller's own tenant.
 * There is no other method on this path: a write gets the standard 404.
 */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin/users')
@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })
@ApiUnauthorizedResponse({ description: 'No session, or the session is not valid (AUTHENTICATION_REQUIRED, SESSION_INVALID).' })
@ApiForbiddenResponse({ description: 'The role may not use the admin console (ROLE_NOT_ALLOWED).' })
export class AdminUsersController {
  constructor(private readonly admin: AdminReadService) {}

  /** Each staff user of the tenant: id, display name, email, role, console, active status and, for an approver, the authority. Never a password hash or tenant id. */
  @Get()
  @ApiOkResponse({ description: 'The tenant\'s staff users, ordered by display name, as `{ users }`.' })
  list(@CurrentPrincipal() principal: Principal): Promise<AdminUsersView> {
    return this.admin.listUsers(principal);
  }
}
