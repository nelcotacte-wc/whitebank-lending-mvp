import { ROLE_LABELS, type Role } from '@whitebank-lending-mvp/core/api';
import { Badge } from '../primitives/badge';

export interface RoleLabelProps {
  readonly role: Role;
  readonly className?: string;
}

/** The human label for a role, e.g. "Loan officer". Never shows the stored value. */
export function RoleLabel({ role, className }: RoleLabelProps) {
  return <Badge className={className}>{ROLE_LABELS[role]}</Badge>;
}
