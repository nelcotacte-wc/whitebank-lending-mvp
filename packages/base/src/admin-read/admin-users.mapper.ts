import { type AdminUserView, consoleForRole } from '@whitebank-lending-mvp/core';
import type { AdminUserRow } from '../staff/staff-users.repository';

/** Builds each response element from named fields, so an extra column on the row never reaches the page. */
export function toAdminUserView(row: AdminUserRow): AdminUserView {
  const authority =
    row.authorityMaxAmount === null || row.authorityGrades === null
      ? null
      : { maxAmount: row.authorityMaxAmount, grades: [...row.authorityGrades] };
  return {
    id: row.id,
    displayName: row.displayName,
    email: row.email,
    role: row.role,
    console: consoleForRole(row.role),
    isActive: row.isActive,
    authority,
  };
}
