import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AdminCreditPolicyView, AdminUsersView, Principal } from '@whitebank-lending-mvp/core';
import { Repository } from 'typeorm';
import { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import { ProductsRepository } from '../products/products.repository';
import { RuleSetsRepository } from '../rule-sets/rule-sets.repository';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { StaffUsersRepository } from '../staff/staff-users.repository';
import { toAdminUserView } from './admin-users.mapper';
import { toAdminCreditPolicyView } from './credit-policy.mapper';

/** The admin console's read-only views (AIM-35): the staff list and the credit policy in force, for the caller's tenant. */
@Injectable()
export class AdminReadService {
  constructor(
    private readonly users: StaffUsersRepository,
    private readonly products: ProductsRepository,
    private readonly ruleSets: RuleSetsRepository,
    private readonly scorecards: ScorecardsRepository,
    @InjectRepository(LoanProductGradeRate) private readonly gradeRates: Repository<LoanProductGradeRate>,
  ) {}

  async listUsers(principal: Principal): Promise<AdminUsersView> {
    const rows = await this.users.listForAdmin(principal.tenantId);
    return { users: rows.map(toAdminUserView) };
  }

  /** The newest product, rule set and scorecard: what a new decision would use. */
  async creditPolicy(principal: Principal): Promise<AdminCreditPolicyView> {
    const product = await this.products.getNewestPersonalLoan(principal.tenantId);
    const [ruleSet, scorecard, gradeRates] = await Promise.all([
      this.ruleSets.newestForProduct(product.id),
      this.scorecards.newestForProduct(product.id),
      this.gradeRates.find({ where: { tenantId: principal.tenantId, loanProductId: product.id } }),
    ]);
    if (!ruleSet || !scorecard) {
      throw new Error('No rule set or scorecard is configured for the newest personal loan');
    }
    return toAdminCreditPolicyView({ product, gradeRates, ruleSet, scorecard });
  }
}
