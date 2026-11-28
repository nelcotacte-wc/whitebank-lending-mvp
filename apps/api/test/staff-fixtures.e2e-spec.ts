import { SEED_IDS } from '@whitebank-lending-mvp/base';
import type { Role } from '@whitebank-lending-mvp/core';
import { getStaffHome } from './support/api-paths';
import { createSecondOperationsUsers, FIXTURE_STAFF, type FixtureStaff } from './support/staff-fixtures';
import { createTestApp, resetAndSeed, signIn, type TestApp } from './support/test-app';
import { queryRows } from './support/applications';
import { setUserRole } from './support/tokens';

// Design assumption 4b-5: test-only staff users for the booking tests, created through the owner
// login and never seeded. These tests check the fixtures themselves.

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  await createSecondOperationsUsers(testApp);
});

beforeEach(() => {
  // Each test signs in; this keeps the sign-in throttle window clear.
  testApp.clock.advanceSeconds(61);
});

afterAll(async () => {
  await testApp.app.close();
});

/** The role and name the staff console's landing data reports for a fresh sign-in as this user. */
async function landingUser(user: Pick<FixtureStaff, 'email' | 'console'>): Promise<{ role: Role; displayName: string }> {
  const session = await signIn(testApp, user.email, user.console);
  const response = await getStaffHome(testApp, session.accessToken);
  expect(response.status).toBe(200);
  return { role: response.body.user.role, displayName: response.body.user.displayName };
}

describe('test-only staff fixtures', () => {
  it.each([FIXTURE_STAFF.nina, FIXTURE_STAFF.lito])('$name signs in and the landing data reports the role $role', async (user) => {
    expect(await landingUser(user)).toEqual({ role: user.role, displayName: user.name });
  });

  it('are not the seeded users: no seeded row has a fixture id or email', async () => {
    const fixtures = [FIXTURE_STAFF.nina, FIXTURE_STAFF.lito];

    const clashes = await queryRows<{ id: string }>(
      testApp,
      'SELECT id FROM staff_users WHERE id = ANY($1) AND (id = ANY($2) OR email = ANY($3))',
      [Object.values(SEED_IDS.staff), fixtures.map((user) => user.id), fixtures.map((user) => user.email)],
    );
    expect(clashes).toEqual([]);
    const seeded = await queryRows<{ n: number }>(testApp, 'SELECT count(*)::int AS n FROM staff_users WHERE id = ANY($1)', [
      Object.values(SEED_IDS.staff),
    ]);
    expect(seeded[0]?.n).toBe(Object.values(SEED_IDS.staff).length);
  });

  it('can be created again without a second row', async () => {
    await createSecondOperationsUsers(testApp);

    const rows = await queryRows<{ n: number }>(
      testApp,
      'SELECT count(*)::int AS n FROM staff_users WHERE id = ANY($1)',
      [[FIXTURE_STAFF.nina.id, FIXTURE_STAFF.lito.id]],
    );
    expect(rows[0]?.n).toBe(2);
    expect(await landingUser(FIXTURE_STAFF.nina)).toMatchObject({ role: 'loan_operations' });
  });

  it('changes a user role, and a new sign-in reports the new role', async () => {
    await setUserRole(testApp, FIXTURE_STAFF.nina.id, 'loan_operations_supervisor');
    expect(await landingUser(FIXTURE_STAFF.nina)).toMatchObject({ role: 'loan_operations_supervisor' });

    await setUserRole(testApp, FIXTURE_STAFF.nina.id, 'loan_operations');
    expect(await landingUser(FIXTURE_STAFF.nina)).toMatchObject({ role: 'loan_operations' });
  });
});
