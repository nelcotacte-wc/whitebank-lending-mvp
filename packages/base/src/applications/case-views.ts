import { ApplicationStatus, APPLICATION_STATUSES, ROLE_LABELS, Role } from '@whitebank-lending-mvp/core';

/** The roles that work cases. The tenant administrator has no case view. */
export type StaffRole = Exclude<Role, typeof Role.TenantAdmin>;

/** What both loan operations roles see: the cases from an accepted offer through disbursement. */
const LOAN_OPERATIONS_VIEW: readonly ApplicationStatus[] = [
  ApplicationStatus.OfferAccepted,
  ApplicationStatus.BookingPendingCheck,
  ApplicationStatus.BookingFailed,
  ApplicationStatus.Booked,
  ApplicationStatus.Disbursed,
];

/**
 * The statuses each role may list and open (design D8). Enforced by the API
 * for the list and for every single-case read. Later slices edit this table
 * together with the transition table.
 */
export const CASE_VIEWS: Readonly<Record<StaffRole, readonly ApplicationStatus[]>> = {
  loan_officer: APPLICATION_STATUSES,
  approver: [ApplicationStatus.Recommended, ApplicationStatus.Approved, ApplicationStatus.Declined],
  loan_operations: LOAN_OPERATIONS_VIEW,
  loan_operations_supervisor: LOAN_OPERATIONS_VIEW,
};

/** The role's view; empty for a role with none (the tenant administrator). */
export function caseViewFor(role: Role): readonly ApplicationStatus[] {
  return role === Role.TenantAdmin ? [] : CASE_VIEWS[role];
}

export function isInCaseView(role: Role, status: ApplicationStatus): boolean {
  return caseViewFor(role).includes(status);
}

/** The 403 detail for a case outside the role's view. */
export function caseOutsideViewDetail(role: Role): string {
  return `Your role (${ROLE_LABELS[role]}) can't open this case at its current stage.`;
}

/** The most rows the case list returns when no `limit` is sent (AIM-34 D5); with a `limit` the list is paged. */
export const CASE_LIST_LIMIT = 200;

/** The most rows one booking exceptions request scans, so it never reads a tenant's whole history (AIM-34 D3). */
export const EXCEPTIONS_SCAN_BOUND = 500;

/** How many rows the booking exceptions scan reads at a time (AIM-34 D3). */
export const EXCEPTIONS_SCAN_BATCH = 100;
