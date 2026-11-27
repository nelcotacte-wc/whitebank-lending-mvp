import type { Console } from '../api/consoles';
import type { Role } from '../api/roles';

/** The signed-in user, set on the request by the authentication guard. */
export interface Principal {
  readonly userId: string;
  readonly tenantId: string;
  readonly displayName: string;
  readonly role: Role;
  readonly console: Console;
}

export interface RequestWithPrincipal {
  principal?: Principal;
}
