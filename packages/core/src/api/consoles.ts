import { Role } from './roles';

/** The two staff-facing web consoles. A session is issued for exactly one. */
export const Console = {
  Backoffice: 'backoffice',
  Admin: 'admin',
} as const;
export type Console = (typeof Console)[keyof typeof Console];

export const CONSOLES: readonly Console[] = Object.values(Console);

/** Which roles may sign in to, and call the endpoints of, each console. */
export const CONSOLE_ROLES: Readonly<Record<Console, readonly Role[]>> = {
  backoffice: [Role.LoanOfficer, Role.Approver, Role.LoanOperations, Role.LoanOperationsSupervisor],
  admin: [Role.TenantAdmin],
};

export const CONSOLE_LABELS: Readonly<Record<Console, string>> = {
  backoffice: 'staff console',
  admin: 'admin console',
};

export function isConsole(value: unknown): value is Console {
  return typeof value === 'string' && (CONSOLES as readonly string[]).includes(value);
}

export function canRoleUseConsole(role: Role, console: Console): boolean {
  return CONSOLE_ROLES[console].includes(role);
}

/** The console a role uses. Every role belongs to exactly one console. */
export function consoleForRole(role: Role): Console {
  switch (role) {
    case Role.LoanOfficer:
    case Role.Approver:
    case Role.LoanOperations:
    case Role.LoanOperationsSupervisor:
      return Console.Backoffice;
    case Role.TenantAdmin:
      return Console.Admin;
    default:
      return assertNever(role);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled role: ${String(value)}`);
}
