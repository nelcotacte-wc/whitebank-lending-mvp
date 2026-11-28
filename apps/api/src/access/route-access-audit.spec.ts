import { Controller, Get, type INestApplication, Post, VERSION_NEUTRAL } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Access, Console, Public, Role } from '@whitebank-lending-mvp/core';
import { auditRouteAccess } from './route-access-audit';

class InheritedHandlers {
  @Get('inherited')
  inherited(): string {
    return 'no rule on the base class handler';
  }

  @Public()
  @Get('inherited-public')
  inheritedPublic(): string {
    return 'public';
  }
}

@Controller('unit-inheriting')
class InheritingController extends InheritedHandlers {}

@Controller('unit-good')
class GoodController {
  @Public()
  @Get('open')
  open(): string {
    return 'open';
  }

  @Access({ console: Console.Backoffice, roles: [Role.Approver] })
  @Get('approvers')
  approvers(): string {
    return 'approvers';
  }

  /** Not a route, so it needs no rule. */
  helper(): string {
    return 'helper';
  }
}

@Controller('unit-class-rule')
@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })
class ClassRuleController {
  @Get()
  list(): string {
    return 'covered by the class rule';
  }
}

@Controller('unit-empty')
@Access({ console: Console.Backoffice, roles: [] })
class EmptyRolesController {
  @Get()
  list(): string {
    return 'nobody';
  }
}

@Controller('unit-wrong-roles')
class WrongRolesController {
  @Access({ console: Console.Admin, roles: [Role.LoanOfficer] })
  @Post()
  create(): string {
    return 'roles outside the console';
  }
}

@Controller({ path: 'unit-versioned', version: '2' })
class VersionedNoRuleController {
  @Get()
  list(): string {
    return 'a v2 handler with no rule';
  }
}

@Controller({ path: 'unit-neutral', version: VERSION_NEUTRAL })
class VersionNeutralController {
  @Access({ console: Console.Backoffice, roles: [Role.Approver] })
  @Get()
  list(): string {
    return 'version-neutral with a rule';
  }
}

async function auditOf(controllers: (new () => object)[]): Promise<{ route: string; problem: string }[]> {
  const moduleRef = await Test.createTestingModule({ controllers }).compile();
  const app: INestApplication = moduleRef.createNestApplication({ logger: false });
  try {
    return auditRouteAccess(app);
  } finally {
    await app.close();
  }
}

describe('auditRouteAccess', () => {
  it('finds nothing wrong with public handlers, named roles, a class-level rule and plain helper methods', async () => {
    await expect(auditOf([GoodController, ClassRuleController])).resolves.toEqual([]);
  });

  it('checks handlers a controller inherits, reporting them under the inheriting controller', async () => {
    await expect(auditOf([InheritingController])).resolves.toEqual([
      { route: 'InheritingController.inherited', problem: 'has neither @Public nor @Access' },
    ]);
  });

  it('gives a rule with no roles its own message', async () => {
    await expect(auditOf([EmptyRolesController])).resolves.toEqual([
      { route: 'EmptyRolesController.list', problem: 'names no roles, so nobody could call it' },
    ]);
  });

  it('reports roles that do not belong to the named console', async () => {
    await expect(auditOf([WrongRolesController])).resolves.toEqual([
      { route: 'WrongRolesController.create', problem: 'names roles outside the admin console' },
    ]);
  });

  it('reports a handler on an explicitly versioned controller that has no access rule', async () => {
    await expect(auditOf([VersionedNoRuleController])).resolves.toEqual([
      { route: 'VersionedNoRuleController.list', problem: 'has neither @Public nor @Access' },
    ]);
  });

  it('finds nothing wrong with a version-neutral controller whose handler has a rule', async () => {
    await expect(auditOf([VersionNeutralController])).resolves.toEqual([]);
  });
});
