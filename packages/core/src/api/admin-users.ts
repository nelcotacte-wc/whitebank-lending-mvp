import type { Console } from './consoles';
import type { Role } from './roles';

// Framework-free response types for the admin console's read-only Users and roles page (AIM-35, design D2).
// The API and the admin console both import them. The response carries only the fields the page shows:
// never a password hash, a session, a token or a tenant id.

/** An approver's authority: the most they may approve and the grades they may approve it for. */
export interface AdminUserAuthorityView {
  /** Exact decimal string with two places (ADR-001), for example "1000000.00". */
  readonly maxAmount: string;
  /** Risk grade letters, for example ["A", "B", "C"]. */
  readonly grades: readonly string[];
}

/** One staff user of the caller's tenant. */
export interface AdminUserView {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly role: Role;
  /** The console the role belongs to (consoleForRole). */
  readonly console: Console;
  readonly isActive: boolean;
  /** Null for a user who is not an approver. */
  readonly authority: AdminUserAuthorityView | null;
}

/** GET /api/v1/admin/users response body, ordered by display name. */
export interface AdminUsersView {
  readonly users: readonly AdminUserView[];
}

/** The exact key set of every user element, so a test and a client can both hold the response to it. */
export const ADMIN_USER_VIEW_KEYS = ['id', 'displayName', 'email', 'role', 'console', 'isActive', 'authority'] as const;
