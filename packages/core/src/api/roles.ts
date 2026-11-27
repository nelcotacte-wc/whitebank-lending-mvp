/** Staff roles. Persisted as these string values (staff_users.role). */
export const Role = {
  LoanOfficer: 'loan_officer',
  Approver: 'approver',
  LoanOperations: 'loan_operations',
  LoanOperationsSupervisor: 'loan_operations_supervisor',
  TenantAdmin: 'tenant_admin',
} as const;
export type Role = (typeof Role)[keyof typeof Role];

export const ROLES: readonly Role[] = Object.values(Role);

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  loan_officer: 'Loan officer',
  approver: 'Approver',
  loan_operations: 'Loan operations',
  loan_operations_supervisor: 'Loan operations supervisor',
  tenant_admin: 'Tenant administrator',
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
