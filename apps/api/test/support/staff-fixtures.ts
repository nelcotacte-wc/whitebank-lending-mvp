import { SEED_IDS } from '@whitebank-lending-mvp/base';
import type { Role } from '@whitebank-lending-mvp/core';
import { ownerConnection, type TestApp } from './test-app';

/**
 * Test-only staff users for the booking tests (design assumption 4b-5): the tests for "same key from
 * another user" and for maker not equal to checker need a second loan operations user and a second
 * supervisor. They are created through the owner login, never seeded, and carry synthetic names.
 * Both sign in with the demo password, like the seeded staff. Changing a user's role is
 * `setUserRole` in ./tokens.
 */
export const FIXTURE_STAFF = {
  nina: {
    id: '5f000000-0000-4000-8000-000000000001',
    email: 'nina.cruz@whitebank.test',
    console: 'backoffice',
    role: 'loan_operations',
    name: 'Nina Cruz',
  },
  lito: {
    id: '5f000000-0000-4000-8000-000000000002',
    email: 'lito.ramos@whitebank.test',
    console: 'backoffice',
    role: 'loan_operations_supervisor',
    name: 'Lito Ramos',
  },
} as const satisfies Record<string, { id: string; email: string; console: 'backoffice'; role: Role; name: string }>;

export type FixtureStaff = (typeof FIXTURE_STAFF)[keyof typeof FIXTURE_STAFF];

/**
 * Creates one fixture user as the owner, in the seed tenant. The password hash is copied from a
 * seeded user, so the user signs in with the demo password without another bcrypt run. Safe to call
 * again: the user is set back to its role and made active.
 */
export async function createFixtureStaff(testApp: TestApp, user: FixtureStaff): Promise<void> {
  const created: unknown[] = await (await ownerConnection(testApp.app)).query(
    `INSERT INTO staff_users (id, tenant_id, email, display_name, role, password_hash, is_active)
       SELECT $1, tenant_id, $2, $3, $4, password_hash, true FROM staff_users WHERE id = $5
     ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, is_active = true
     RETURNING id`,
    [user.id, user.email, user.name, user.role, SEED_IDS.staff.marcoBautista],
  );
  // The INSERT ... SELECT inserts nothing when the seeded source row is missing; fail instead of passing silently.
  if (created.length === 0) {
    throw new Error('createFixtureStaff: the seeded loan operations user is missing; run resetAndSeed first');
  }
}

/** Nina Cruz (loan operations) and Lito Ramos (loan operations supervisor). Call after the seed. */
export async function createSecondOperationsUsers(testApp: TestApp): Promise<void> {
  await createFixtureStaff(testApp, FIXTURE_STAFF.nina);
  await createFixtureStaff(testApp, FIXTURE_STAFF.lito);
}
