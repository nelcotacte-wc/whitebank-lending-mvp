import { ADMIN_USER_VIEW_KEYS, Console, Role } from '@whitebank-lending-mvp/core';
import type { AdminUserRow } from '../staff/staff-users.repository';
import { toAdminUserView } from './admin-users.mapper';

const row: AdminUserRow = {
  id: 'u-1',
  displayName: 'Rina Aquino',
  email: 'rina.aquino@whitebank.test',
  role: Role.Approver,
  isActive: true,
  authorityMaxAmount: '1000000.00',
  authorityGrades: ['A', 'B', 'C'],
};

describe('toAdminUserView (admin-read-only-views: Users response fields)', () => {
  it('has exactly the named keys, even when the row carries extra columns', () => {
    const view = toAdminUserView({ ...row, passwordHash: '$2b$10$abc', tenantId: 't-1' } as AdminUserRow);

    expect(Object.keys(view).sort()).toEqual([...ADMIN_USER_VIEW_KEYS].sort());
    expect(JSON.stringify(view)).not.toMatch(/\$2[aby]\$|t-1/);
  });

  it('gives an approver the amount as an exact string and the grades', () => {
    expect(toAdminUserView(row).authority).toEqual({ maxAmount: '1000000.00', grades: ['A', 'B', 'C'] });
  });

  it('gives a user with no authority row a null authority', () => {
    expect(toAdminUserView({ ...row, authorityMaxAmount: null, authorityGrades: null }).authority).toBeNull();
  });

  it.each([
    [Role.LoanOfficer, Console.Backoffice],
    [Role.Approver, Console.Backoffice],
    [Role.LoanOperations, Console.Backoffice],
    [Role.LoanOperationsSupervisor, Console.Backoffice],
    [Role.TenantAdmin, Console.Admin],
  ])('derives the console from the role %s', (role, console) => {
    expect(toAdminUserView({ ...row, role }).console).toBe(console);
  });

  it('passes the inactive state through', () => {
    expect(toAdminUserView({ ...row, isActive: false }).isActive).toBe(false);
  });
});
