import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Console } from '../api/consoles';
import { Role } from '../api/roles';
import { AuthenticationRequiredError, RoleNotAllowedError } from '../errors/domain-error';
import { Access, Public } from './access.decorators';
import { AccessGuard } from './access.guard';
import type { Principal } from './principal';

class Endpoints {
  @Public()
  open(): void {}

  @Access({ console: Console.Backoffice, roles: [Role.LoanOfficer, Role.Approver] })
  staffOnly(): void {}

  undecorated(): void {}
}

const paolo: Principal = {
  userId: 'u1',
  tenantId: 't1',
  displayName: 'Paolo Tan',
  role: Role.LoanOfficer,
  console: Console.Backoffice,
};

function contextFor(handler: keyof Endpoints, principal?: Principal): ExecutionContext {
  const request = principal ? { principal } : {};
  return {
    getHandler: () => Endpoints.prototype[handler],
    getClass: () => Endpoints,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('AccessGuard', () => {
  const guard = new AccessGuard(new Reflector());

  it('allows a public endpoint without a principal', () => {
    expect(guard.canActivate(contextFor('open'))).toBe(true);
  });

  it('allows a matching console and role', () => {
    expect(guard.canActivate(contextFor('staffOnly', paolo))).toBe(true);
  });

  it('denies an endpoint with no access rule (deny by default)', () => {
    expect(() => guard.canActivate(contextFor('undecorated', paolo))).toThrow(RoleNotAllowedError);
  });

  it('denies a session issued for another console', () => {
    expect(() => guard.canActivate(contextFor('staffOnly', { ...paolo, console: Console.Admin }))).toThrow(
      RoleNotAllowedError,
    );
  });

  it('denies a role outside the rule', () => {
    expect(() =>
      guard.canActivate(contextFor('staffOnly', { ...paolo, role: Role.LoanOperations })),
    ).toThrow(RoleNotAllowedError);
  });

  it('denies an @Access endpoint reached with no principal, so a wrong guard order fails closed', () => {
    expect(() => guard.canActivate(contextFor('staffOnly'))).toThrow(AuthenticationRequiredError);
  });
});
