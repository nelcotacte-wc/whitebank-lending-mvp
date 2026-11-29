import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RuleSet } from './rule-set.entity';

@Injectable()
export class RuleSetsRepository {
  constructor(@InjectRepository(RuleSet) private readonly ruleSets: Repository<RuleSet>) {}

  /** The rule set with the highest numeric version for a product version (v10 is newer than v9), or null. */
  newestForProduct(loanProductId: string): Promise<RuleSet | null> {
    return this.ruleSets
      .createQueryBuilder('rule_set')
      .where('rule_set.loan_product_id = :loanProductId', { loanProductId })
      .orderBy('CAST(substring(rule_set.version FROM 2) AS integer)', 'DESC')
      .getOne();
  }

  /** One stored rule set version by id. Throws when it does not exist (a record that points at it is then broken). */
  getById(id: string): Promise<RuleSet> {
    return this.ruleSets.findOneByOrFail({ id });
  }
}
