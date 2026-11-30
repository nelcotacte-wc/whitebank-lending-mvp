import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { ADMIN_USER_VIEW_KEYS, API_DOCS_PATH, type AdminCreditPolicyView, type AdminUsersView } from '@whitebank-lending-mvp/core';
import { auditRouteAccess } from '../src/access/route-access-audit';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { createTestApp, ownerConnection, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';
import { bearer } from './support/tokens';

// admin-read-only-views and role-access specs (AIM-35): the two read-only admin endpoints.

const USERS = v1('/admin/users');
const POLICY = v1('/admin/credit-policy');
const OTHER_TENANT = 'b3500000-0000-4000-8000-0000000000a1';
const OTHER_USER = 'b3500000-0000-4000-8000-0000000000a2';
const INACTIVE_USER = 'b3500000-0000-4000-8000-0000000000a3';

let testApp: TestApp;
let leo: string;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  testApp.clock.advanceSeconds(61);
  leo = (await signIn(testApp, STAFF.leo.email, STAFF.leo.console)).accessToken;
});

afterAll(async () => {
  await testApp.app.close();
});

async function readUsers(): Promise<AdminUsersView> {
  const response = await testApp.http().get(USERS).set(bearer(leo));
  expect(response.status).toBe(200);
  return response.body as AdminUsersView;
}

describe('admin-read-only-views: users', () => {
  it('Users response fields: six users, exactly the named keys, no hash or tenant id', async () => {
    const response = await testApp.http().get(USERS).set(bearer(leo));
    const { users } = response.body as AdminUsersView;

    expect(users).toHaveLength(6);
    for (const user of users) {
      expect(Object.keys(user).sort()).toEqual([...ADMIN_USER_VIEW_KEYS].sort());
    }
    expect(response.text).not.toMatch(/\$2[aby]\$|password|tenantId|tenant_id/i);
    expect(response.text).not.toContain(SEED_IDS.tenant);
  });

  it('shows the approvers authority and no authority for the others', async () => {
    const { users } = await readUsers();
    const byName = new Map(users.map((user) => [user.displayName, user]));

    expect(byName.get('Rina Aquino')?.authority).toEqual({ maxAmount: '1000000.00', grades: ['A', 'B', 'C'] });
    expect(byName.get('Ben Castro')?.authority).toEqual({ maxAmount: '250000.00', grades: ['A', 'B', 'C'] });
    expect(byName.get('Paolo Tan')?.authority).toBeNull();
    expect(byName.get('Leo Santiago')).toMatchObject({ role: 'tenant_admin', console: 'admin', isActive: true });
  });

  it("Only the caller's tenant, and an inactive user reads as inactive", async () => {
    const db = await ownerConnection(testApp.app);
    const hash = '$2b$10$syntheticsyntheticsyntheticsyntheticsyntheticsynthe';
    await db.query(`INSERT INTO tenants (id, code, name) VALUES ($1, 'other-aim35', 'Other tenant')`, [OTHER_TENANT]);
    await db.query(
      `INSERT INTO staff_users (id, tenant_id, email, display_name, role, password_hash, is_active) VALUES ($1, $2, 'other@other.test', 'Other Tenant User', 'loan_officer', $3, true)`,
      [OTHER_USER, OTHER_TENANT, hash],
    );
    await db.query(
      `INSERT INTO staff_users (id, tenant_id, email, display_name, role, password_hash, is_active) VALUES ($1, $2, 'zed.inactive@whitebank.test', 'Zed Inactive', 'loan_officer', $3, false)`,
      [INACTIVE_USER, SEED_IDS.tenant, hash],
    );

    const { users } = await readUsers();

    expect(users.map((user) => user.id)).not.toContain(OTHER_USER);
    expect(users.find((user) => user.id === INACTIVE_USER)?.isActive).toBe(false);
    expect(users).toHaveLength(7);
  });
});

describe('admin-read-only-views: credit policy', () => {
  it('Credit policy response: names the versions in force and gives money and rates as strings', async () => {
    const response = await testApp.http().get(POLICY).set(bearer(leo));
    const policy = response.body as AdminCreditPolicyView;

    expect(response.status).toBe(200);
    expect(Object.keys(policy).sort()).toEqual(['product', 'ruleSet', 'scorecard']);
    expect(policy.product).toMatchObject({
      name: 'Personal loan v1',
      minAmount: '20000.00',
      maxAmount: '500000.00',
      autoApprovalLimit: '300000.00',
      minTenorMonths: 6,
      maxTenorMonths: 36,
      processingFeeRate: '2.0000',
    });
    expect(policy.product.gradeRates.map((rate) => rate.monthlyRate)).toEqual(['1.2000', '1.4000', '1.6000', '1.8000', '2.0000']);
    expect(policy.ruleSet).toMatchObject({ name: 'Rule set v1', bands: { approveFromScore: 700, referFromScore: 600 } });
    const dtiFactor = policy.scorecard.factors.find((factor) => factor.label === 'Debt-to-income ratio');
    expect(dtiFactor?.points.map((line) => line.bound)).toEqual([
      { kind: 'below', value: '0.25' },
      { kind: 'below', value: '0.35' },
      { kind: 'below', value: '0.45' },
      { kind: 'from', value: '0.45' },
    ]);
    expect(policy.ruleSet.gradeMinimumScores.map((band) => band.minScore)).toEqual([740, 700, 600, 560, 0]);
    expect(policy.scorecard).toMatchObject({ name: 'Scorecard v1', basePoints: 552 });
  });
});

describe('role-access: there is no way to change data through these paths', () => {
  it.each([USERS, POLICY].flatMap((path) => (['post', 'put', 'patch', 'delete'] as const).map((method) => [method, path] as const)))(
    '%s %s answers a 404 problem detail and changes nothing',
    async (method, path) => {
      const before = (await testApp.http().get(USERS).set(bearer(leo))).body;

      const response = await testApp.http()[method](path).set(bearer(leo)).send({ displayName: 'Changed', id: randomUUID() });

      expectProblem(response, 404, 'NOT_FOUND');
      expect((await testApp.http().get(USERS).set(bearer(leo))).body).toEqual(before);
    },
  );
});

describe('role-access: both routes are audited and documented', () => {
  it('Both routes are in the route-access audit: it finds nothing, and both declare the admin console', () => {
    expect(auditRouteAccess(testApp.app)).toEqual([]);
  });

  it('Swagger documents both with the 401 and 403 answers', async () => {
    const response = await testApp.http().get(`${API_DOCS_PATH}-json`);
    const paths = (response.body as { paths: Record<string, { get?: { responses: Record<string, unknown> } }> }).paths;

    for (const path of [USERS, POLICY]) {
      const operation = paths[path]?.get;
      expect(operation).toBeDefined();
      expect(Object.keys(operation?.responses ?? {})).toEqual(expect.arrayContaining(['200', '401', '403']));
    }
  });
});
