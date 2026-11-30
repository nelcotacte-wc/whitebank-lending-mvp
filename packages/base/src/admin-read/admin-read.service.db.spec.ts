import { randomUUID } from 'node:crypto';
import { ADMIN_USER_VIEW_KEYS, Console, type Principal, Role } from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import { ProductsRepository } from '../products/products.repository';
import { LoanProduct } from '../products/loan-product.entity';
import { RuleSet } from '../rule-sets/rule-set.entity';
import { RuleSetsRepository } from '../rule-sets/rule-sets.repository';
import { Scorecard } from '../scorecards/scorecard.entity';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { StaffUser } from '../staff/staff-user.entity';
import { StaffUsersRepository } from '../staff/staff-users.repository';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { AdminReadService } from './admin-read.service';

// The admin console's read-only views against a real database (admin-read-only-views spec, AIM-35).

const leo: Principal = {
  userId: SEED_IDS.staff.leoSantiago,
  tenantId: SEED_IDS.tenant,
  displayName: 'Leo Santiago',
  role: Role.TenantAdmin,
  console: Console.Admin,
};
const OTHER_TENANT = 'b3500000-0000-4000-8000-000000000001';
const OTHER_USER = 'b3500000-0000-4000-8000-000000000002';
const INACTIVE_USER = 'b3500000-0000-4000-8000-000000000003';

describe('AdminReadService (admin-read-only-views, database)', () => {
  let dataSource: DataSource;
  let service: AdminReadService;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    service = new AdminReadService(
      new StaffUsersRepository(dataSource.getRepository(StaffUser)),
      new ProductsRepository(dataSource.getRepository(LoanProduct)),
      new RuleSetsRepository(dataSource.getRepository(RuleSet)),
      new ScorecardsRepository(dataSource.getRepository(Scorecard)),
      dataSource.getRepository(LoanProductGradeRate),
    );
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  async function insertUser(id: string, tenantId: string, name: string, email: string, isActive: boolean): Promise<void> {
    await dataSource.query(
      `INSERT INTO staff_users (id, tenant_id, email, display_name, role, password_hash, is_active)
       VALUES ($1, $2, $3, $4, 'loan_officer', $5, $6)`,
      [id, tenantId, email, name, '$2b$10$syntheticsyntheticsyntheticsyntheticsyntheticsynthe', isActive],
    );
  }

  describe('listUsers', () => {
    it('Users response fields: exactly the named keys on every element and no hash anywhere', async () => {
      const { users } = await service.listUsers(leo);

      expect(users).toHaveLength(6);
      for (const user of users) {
        expect(Object.keys(user).sort()).toEqual([...ADMIN_USER_VIEW_KEYS].sort());
      }
      expect(JSON.stringify(users)).not.toMatch(/\$2[aby]\$/);
      expect(JSON.stringify(users)).not.toContain(SEED_IDS.tenant);
    });

    it('orders by display name and derives the console from the role', async () => {
      const { users } = await service.listUsers(leo);

      expect(users.map((user) => user.displayName)).toEqual([
        'Ben Castro',
        'Ella Reyes',
        'Leo Santiago',
        'Marco Bautista',
        'Paolo Tan',
        'Rina Aquino',
      ]);
      expect(users.find((user) => user.displayName === 'Leo Santiago')).toMatchObject({ role: 'tenant_admin', console: 'admin' });
      expect(users.find((user) => user.displayName === 'Paolo Tan')).toMatchObject({ role: 'loan_officer', console: 'backoffice', isActive: true });
    });

    it('Approvers show their authority as exact strings and the others have none', async () => {
      const { users } = await service.listUsers(leo);
      const byName = new Map(users.map((user) => [user.displayName, user]));

      expect(byName.get('Rina Aquino')?.authority).toEqual({ maxAmount: '1000000.00', grades: ['A', 'B', 'C'] });
      expect(byName.get('Ben Castro')?.authority).toEqual({ maxAmount: '250000.00', grades: ['A', 'B', 'C'] });
      for (const name of ['Paolo Tan', 'Marco Bautista', 'Ella Reyes', 'Leo Santiago']) {
        expect(byName.get(name)?.authority).toBeNull();
      }
    });

    it("Only the caller's tenant: a user of another tenant is absent", async () => {
      await dataSource.query(`INSERT INTO tenants (id, code, name) VALUES ($1, 'other', 'Other tenant')`, [OTHER_TENANT]);
      await insertUser(OTHER_USER, OTHER_TENANT, 'Other Tenant User', 'other.user@other.test', true);

      const { users } = await service.listUsers(leo);

      expect(users).toHaveLength(6);
      expect(users.map((user) => user.id)).not.toContain(OTHER_USER);
    });

    it('An inactive user reads as inactive', async () => {
      await insertUser(INACTIVE_USER, SEED_IDS.tenant, 'Zed Inactive', 'zed.inactive@whitebank.test', false);

      const { users } = await service.listUsers(leo);

      expect(users.find((user) => user.id === INACTIVE_USER)?.isActive).toBe(false);
      expect(users.filter((user) => user.isActive)).toHaveLength(6);
    });
  });

  describe('creditPolicy', () => {
    it('Credit policy response: the seeded product, rule set and scorecard versions', async () => {
      const policy = await service.creditPolicy(leo);

      expect(policy.product).toEqual({
        code: 'PL',
        name: 'Personal loan v1',
        version: 1,
        minAmount: '20000.00',
        maxAmount: '500000.00',
        autoApprovalLimit: '300000.00',
        minTenorMonths: 6,
        maxTenorMonths: 36,
        processingFeeRate: '2.0000',
        gradeRates: [
          { grade: 'A', monthlyRate: '1.2000' },
          { grade: 'B', monthlyRate: '1.4000' },
          { grade: 'C', monthlyRate: '1.6000' },
          { grade: 'D', monthlyRate: '1.8000' },
          { grade: 'E', monthlyRate: '2.0000' },
        ],
      });
      expect(policy.ruleSet.name).toBe('Rule set v1');
      expect(policy.ruleSet.knockouts).toEqual([
        { description: 'Applicant age is outside 21 to 65 years' },
        { description: 'The applicant matches a sanctions list' },
        { description: 'The applicant has an existing default' },
      ]);
      expect(policy.ruleSet.knockouts[0]?.description).toContain('21 to 65');
      expect(policy.ruleSet.referralTriggers.map((trigger) => [trigger.description, trigger.threshold])).toEqual([
        ['Debt-to-income ratio is above the limit', '0.40'],
        ['Stated and verified income differ by more than the allowed share', '0.15'],
        ['The credit file is thin', null],
        ['The amount is above the auto-approval limit', null],
        ['The score is in the refer band', null],
      ]);
      expect(policy.ruleSet.bands).toEqual({ approveFromScore: 700, referFromScore: 600 });
      expect(policy.ruleSet.gradeMinimumScores).toEqual([
        { grade: 'A', minScore: 740 },
        { grade: 'B', minScore: 700 },
        { grade: 'C', minScore: 600 },
        { grade: 'D', minScore: 560 },
        { grade: 'E', minScore: 0 },
      ]);
      expect(policy.scorecard.name).toBe('Scorecard v1');
      expect(policy.scorecard.basePoints).toBe(552);
      expect(policy.scorecard.factors.map((factor) => factor.label)).toEqual([
        'Credit history',
        'Credit file',
        'Debt-to-income ratio',
        'Employment',
        'Recent missed payment',
      ]);
      expect(policy.scorecard.factors.find((factor) => factor.label === 'Credit history')?.points).toEqual([
        { label: 'Each full year, up to 8 years', bound: null, points: 10 },
      ]);
      expect(policy.scorecard.factors.find((factor) => factor.label === 'Debt-to-income ratio')?.points).toEqual([
        { label: 'Ratio below 0.25', bound: { kind: 'below', value: '0.25' }, points: 45 },
        { label: 'Ratio below 0.35', bound: { kind: 'below', value: '0.35' }, points: 25 },
        { label: 'Ratio below 0.45', bound: { kind: 'below', value: '0.45' }, points: 0 },
        { label: 'Ratio 0.45 or above', bound: { kind: 'from', value: '0.45' }, points: -35 },
      ]);
      expect(policy.scorecard.recommendedAmount).toEqual({ incomeMultiple: '4', roundDownTo: '10000.00' });
    });

    it('uses the newest rule set version', async () => {
      const [existing] = await dataSource.query<{ definition: unknown }[]>(`SELECT definition FROM rule_sets LIMIT 1`);
      await dataSource.query(
        `INSERT INTO rule_sets (id, tenant_id, loan_product_id, version, definition)
         SELECT $1, tenant_id, loan_product_id, 'v2', definition FROM rule_sets LIMIT 1`,
        [randomUUID()],
      );

      expect(existing).toBeDefined();
      expect((await service.creditPolicy(leo)).ruleSet.name).toBe('Rule set v2');
    });
  });
});
