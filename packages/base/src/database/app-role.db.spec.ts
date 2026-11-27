import type { DataSource } from 'typeorm';
import { connectTestDatabase } from '../testing/test-database';
import { ensureAppRole } from './app-role';

const ROLE = 'whitebank_app_unit_check';

interface RoleRow {
  rolcanlogin: boolean;
  rolsuper: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  rolinherit: boolean;
  rolreplication: boolean;
}

describe('ensureAppRole', () => {
  let owner: DataSource;

  const attributes = async (): Promise<RoleRow[]> =>
    owner.query(
      'SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolinherit, rolreplication FROM pg_roles WHERE rolname = $1',
      [ROLE],
    );

  beforeAll(async () => {
    owner = await connectTestDatabase();
    await owner.query(`DROP ROLE IF EXISTS ${ROLE}`);
  });

  afterAll(async () => {
    await owner.query(`DROP ROLE IF EXISTS ${ROLE}`);
    await owner.destroy();
  });

  it('creates a login that is not a superuser and cannot create databases or roles', async () => {
    await ensureAppRole(owner, { username: ROLE, password: 'first-password-1' });

    expect(await attributes()).toEqual([
      {
        rolcanlogin: true,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolinherit: false,
        rolreplication: false,
      },
    ]);
  });

  it('is idempotent and applies a changed password and attributes', async () => {
    await owner.query(`ALTER ROLE ${ROLE} CREATEDB INHERIT`);

    await ensureAppRole(owner, { username: ROLE, password: "second'password-2" });
    await ensureAppRole(owner, { username: ROLE, password: "second'password-2" });

    const [row] = await attributes();
    expect(row).toMatchObject({ rolcreatedb: false, rolinherit: false, rolcanlogin: true });
    const count: { n: string }[] = await owner.query('SELECT count(*) AS n FROM pg_roles WHERE rolname = $1', [ROLE]);
    expect(count[0]?.n).toBe('1');
  });
});
