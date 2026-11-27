import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ConsoleHomeService } from '@whitebank-lending-mvp/base';
import { Access, Console, type ConsoleHome, CurrentPrincipal, type Principal, Role } from '@whitebank-lending-mvp/core';

/** Landing data for the staff console (role-access spec, design D3 access table). */
@ApiTags('consoles')
@ApiBearerAuth()
@Controller('backoffice')
@Access({
  console: Console.Backoffice,
  roles: [Role.LoanOfficer, Role.Approver, Role.LoanOperations, Role.LoanOperationsSupervisor],
})
export class BackofficeHomeController {
  constructor(private readonly homes: ConsoleHomeService) {}

  @Get('home')
  home(@CurrentPrincipal() principal: Principal): ConsoleHome {
    return this.homes.forPrincipal(principal);
  }
}

/** Landing data for the admin console. */
@ApiTags('consoles')
@ApiBearerAuth()
@Controller('admin')
@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })
export class AdminHomeController {
  constructor(private readonly homes: ConsoleHomeService) {}

  @Get('home')
  home(@CurrentPrincipal() principal: Principal): ConsoleHome {
    return this.homes.forPrincipal(principal);
  }
}
