import { Console, type Principal, Role } from '@whitebank-lending-mvp/core';
import { ConsoleHomeService, UPCOMING_FEATURES } from './console-home.service';

const principal = (role: Role, console: Console): Principal => ({
  userId: 'u-1',
  tenantId: 't-1',
  displayName: 'Test User',
  role,
  console,
});

const CASE_LIST = { key: 'case-list', label: 'Case list', href: '/cases' };
const NEW_APPLICATION = { key: 'new-application', label: 'New application', href: '/applications/new' };

describe('ConsoleHomeService (loan-applications: Landing page leads to the cases)', () => {
  const service = new ConsoleHomeService();

  it('gives the loan officer "Case list" and "New application"', () => {
    expect(service.forPrincipal(principal(Role.LoanOfficer, Console.Backoffice)).available).toEqual([CASE_LIST, NEW_APPLICATION]);
  });

  it.each([Role.Approver, Role.LoanOperations, Role.LoanOperationsSupervisor])('gives %s only "Case list"', (role) => {
    expect(service.forPrincipal(principal(role, Console.Backoffice)).available).toEqual([CASE_LIST]);
  });

  it('gives the tenant administrator nothing', () => {
    expect(service.forPrincipal(principal(Role.TenantAdmin, Console.Admin)).available).toEqual([]);
  });

  it('no longer lists the case list as upcoming', () => {
    expect(UPCOMING_FEATURES.backoffice.map((feature) => feature.key)).not.toContain('case-list');
  });

  it.each(['referral-review', 'approvals', 'booking'])('no longer lists "%s" as upcoming, because it is built', (key) => {
    const keys = service.forPrincipal(principal(Role.LoanOfficer, Console.Backoffice)).upcoming.map((feature) => feature.key);

    expect(keys).not.toContain(key);
    expect(UPCOMING_FEATURES.backoffice.map((feature) => feature.key)).not.toContain(key);
  });

  it('lists nothing as upcoming on the staff console, as every planned staff feature is built', () => {
    expect(service.forPrincipal(principal(Role.LoanOperations, Console.Backoffice)).upcoming).toEqual([]);
  });

  it('lists nothing as upcoming on the admin console, as the simulated service controls (AIM-9) are built', () => {
    const upcoming = service.forPrincipal(principal(Role.TenantAdmin, Console.Admin)).upcoming;

    expect(upcoming).toEqual([]);
    expect(upcoming.map((feature) => feature.key)).not.toContain('simulated-services');
    expect(UPCOMING_FEATURES.admin).toEqual([]);
  });
});
