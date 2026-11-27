import type { DataSource } from 'typeorm';
import { ensureAppRole, InvalidAppRoleError, quoteIdentifier } from './app-role';

describe('app role validation (no database needed)', () => {
  it.each(['whitebank_app', '_svc', 'a1'])('accepts and double-quotes %s', (name) => {
    expect(quoteIdentifier(name)).toBe(`"${name}"`);
  });

  it.each(['', 'Whitebank', '1app', 'app-user', 'app user', 'app"; DROP ROLE x; --', 'app;', 'a'.repeat(64)])(
    'refuses the name %p',
    (name) => {
      expect(() => quoteIdentifier(name)).toThrow(InvalidAppRoleError);
    },
  );

  it('refuses a bad name before touching the database', async () => {
    const owner = { query: jest.fn(), createQueryRunner: jest.fn() } as unknown as DataSource;

    await expect(ensureAppRole(owner, { username: 'Bad Name', password: 'x' })).rejects.toThrow(InvalidAppRoleError);
    expect(owner.query).not.toHaveBeenCalled();
    expect(owner.createQueryRunner).not.toHaveBeenCalled();
  });

  it('refuses an empty password without echoing it', async () => {
    const owner = { query: jest.fn(), createQueryRunner: jest.fn() } as unknown as DataSource;

    await expect(ensureAppRole(owner, { username: 'whitebank_app', password: '' })).rejects.toThrow(/password must be set/);
    expect(owner.createQueryRunner).not.toHaveBeenCalled();
  });
});
