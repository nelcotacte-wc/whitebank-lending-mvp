import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LoanProduct } from './loan-product.entity';

/** The product code this release offers and submits against (loan-applications spec: personal loan). */
export const PERSONAL_LOAN_CODE = 'PL';

@Injectable()
export class ProductsRepository {
  constructor(@InjectRepository(LoanProduct) private readonly products: Repository<LoanProduct>) {}

  /** The personal loan version with the highest version number for the tenant. Throws when none is configured. */
  async getNewestPersonalLoan(tenantId: string): Promise<LoanProduct> {
    const product = await this.products.findOne({
      where: { tenantId, code: PERSONAL_LOAN_CODE },
      order: { version: 'DESC' },
    });
    if (!product) {
      throw new Error('No personal loan version is configured for this tenant');
    }
    return product;
  }

  /** One stored product version by id. Throws when it does not exist (a record that points at it is then broken). */
  getById(id: string): Promise<LoanProduct> {
    return this.products.findOneByOrFail({ id });
  }
}
