import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Scorecard } from './scorecard.entity';

@Injectable()
export class ScorecardsRepository {
  constructor(@InjectRepository(Scorecard) private readonly scorecards: Repository<Scorecard>) {}

  /** The scorecard with the highest numeric version for a product version (v10 is newer than v9), or null. */
  newestForProduct(loanProductId: string): Promise<Scorecard | null> {
    return this.scorecards
      .createQueryBuilder('scorecard')
      .where('scorecard.loan_product_id = :loanProductId', { loanProductId })
      .orderBy("CAST(substring(scorecard.version FROM 2) AS integer)", 'DESC')
      .getOne();
  }

  /** One stored scorecard version by id. Throws when it does not exist (a record that points at it is then broken). */
  getById(id: string): Promise<Scorecard> {
    return this.scorecards.findOneByOrFail({ id });
  }
}
