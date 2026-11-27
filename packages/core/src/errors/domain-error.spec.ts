import { Role } from '../api/roles';
import { RoleNotAllowedError } from './domain-error';

describe('RoleNotAllowedError', () => {
  it('uses the default wording with the role label', () => {
    expect(new RoleNotAllowedError(Role.Approver).detail).toBe(
      'Your role (Approver) cannot use this. Sign in with an account that has access.',
    );
  });

  it('uses the detail it is given, for a case outside the role\'s view', () => {
    const error = new RoleNotAllowedError(Role.Approver, "Your role (Approver) can't open this case at its current stage.");

    expect(error.code).toBe('ROLE_NOT_ALLOWED');
    expect(error.detail).toBe("Your role (Approver) can't open this case at its current stage.");
  });
});
