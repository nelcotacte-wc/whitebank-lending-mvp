import { ADMIN_USER_VIEW_KEYS, type AdminUserView } from './admin-users';
import { consoleForRole } from './consoles';
import { ROLES } from './roles';

describe('admin users contract (AIM-35)', () => {
  it('names exactly the seven fields of a user element, none of them a secret', () => {
    const view: AdminUserView = {
      id: 'u',
      displayName: 'N',
      email: 'e',
      role: 'approver',
      console: 'backoffice',
      isActive: true,
      authority: { maxAmount: '1.00', grades: ['A'] },
    };

    expect(Object.keys(view).sort()).toEqual([...ADMIN_USER_VIEW_KEYS].sort());
    expect(ADMIN_USER_VIEW_KEYS).not.toContain('passwordHash');
    expect(ADMIN_USER_VIEW_KEYS).not.toContain('tenantId');
  });

  it('maps every role to exactly one console', () => {
    expect(ROLES.map((role) => consoleForRole(role))).toEqual(['backoffice', 'backoffice', 'backoffice', 'backoffice', 'admin']);
  });
});
