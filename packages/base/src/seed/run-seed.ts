import { Environment, toDecimal } from '@whitebank-lending-mvp/core';
import { type DataSource, type EntityManager, type EntityTarget, In, type ObjectLiteral } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { Applicant } from '../applicants/applicant.entity';
import { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import { LoanProduct } from '../products/loan-product.entity';
import { RuleSet } from '../rule-sets/rule-set.entity';
import { Scorecard } from '../scorecards/scorecard.entity';
import { ApprovalAuthority } from '../staff/approval-authority.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { hashPassword } from '../staff-auth/password-hasher';
import { Tenant } from '../tenancy/tenant.entity';
import {
  SEED_APPLICANTS,
  SEED_APPROVAL_AUTHORITIES,
  SEED_PERSONAL_LOAN_V1,
  SEED_PERSONAL_LOAN_V1_RATES,
  SEED_RULE_SET_V1,
  SEED_SCORECARD_V1,
  SEED_STAFF,
  SEED_TENANT,
} from './seed-data';

export interface SeedOptions {
  readonly demoPassword: string;
  readonly environment: Environment;
}

export class SeedRefusedError extends Error {
  constructor() {
    super('Seeding is disabled in production.');
    this.name = 'SeedRefusedError';
  }
}

/**
 * Loads the synthetic seed in one transaction. Every row has a fixed id and is
 * inserted with ON CONFLICT DO NOTHING, so a second run creates nothing and
 * changes nothing, password hashes included (design D8).
 */
export async function runSeed(dataSource: DataSource, options: SeedOptions): Promise<void> {
  if (options.environment === Environment.Production) {
    throw new SeedRefusedError();
  }
  const newStaffHashes = await hashPasswordsForMissingStaff(dataSource, options.demoPassword);

  await dataSource.transaction(async (manager) => {
    const tenantId = SEED_TENANT.id;
    await insertIfAbsent(manager, Tenant, [SEED_TENANT]);
    await insertIfAbsent(
      manager,
      StaffUser,
      SEED_STAFF.flatMap((user) => {
        const passwordHash = newStaffHashes.get(user.id);
        return passwordHash === undefined ? [] : [{ ...user, tenantId, passwordHash, isActive: true }];
      }),
    );
    await insertIfAbsent(
      manager,
      ApprovalAuthority,
      SEED_APPROVAL_AUTHORITIES.map((authority) => ({
        ...authority,
        tenantId,
        grades: [...authority.grades],
        maxAmount: toDecimal(authority.maxAmount),
      })),
    );
    await insertIfAbsent(
      manager,
      Applicant,
      SEED_APPLICANTS.map((applicant) => ({ ...applicant, tenantId })),
    );
    await insertIfAbsent(manager, LoanProduct, [
      {
        ...SEED_PERSONAL_LOAN_V1,
        tenantId,
        minAmount: toDecimal(SEED_PERSONAL_LOAN_V1.minAmount),
        maxAmount: toDecimal(SEED_PERSONAL_LOAN_V1.maxAmount),
        autoApprovalLimit: toDecimal(SEED_PERSONAL_LOAN_V1.autoApprovalLimit),
        processingFeeRate: toDecimal(SEED_PERSONAL_LOAN_V1.processingFeeRate),
      },
    ]);
    await insertIfAbsent(
      manager,
      LoanProductGradeRate,
      SEED_PERSONAL_LOAN_V1_RATES.map((rate) => ({
        loanProductId: SEED_PERSONAL_LOAN_V1.id,
        grade: rate.grade,
        tenantId,
        monthlyAddOnRate: toDecimal(rate.monthlyAddOnRate),
      })),
    );
    await insertIfAbsent(manager, RuleSet, [{ ...SEED_RULE_SET_V1, tenantId }]);
    await insertIfAbsent(manager, Scorecard, [{ ...SEED_SCORECARD_V1, tenantId }]);
  });
}

/** Hashes only for staff not yet stored, so existing hashes are never recomputed. */
async function hashPasswordsForMissingStaff(dataSource: DataSource, demoPassword: string): Promise<Map<string, string>> {
  const ids = SEED_STAFF.map((user) => user.id);
  const existing = await dataSource.getRepository(StaffUser).find({ select: { id: true }, where: { id: In(ids) } });
  const existingIds = new Set(existing.map((user) => user.id));
  const missing = ids.filter((id) => !existingIds.has(id));
  const hashes = await Promise.all(missing.map(async (id) => [id, await hashPassword(demoPassword)] as const));
  return new Map(hashes);
}

async function insertIfAbsent<T extends ObjectLiteral>(
  manager: EntityManager,
  entity: EntityTarget<T>,
  rows: readonly QueryDeepPartialEntity<T>[],
): Promise<void> {
  if (rows.length === 0) {
    return;
  }
  await manager
    .createQueryBuilder()
    .insert()
    .into(entity)
    .values([...rows])
    .orIgnore()
    .execute();
}
