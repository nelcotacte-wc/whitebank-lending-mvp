import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { MoneyDecimal, OfferBasis, OfferScheduleLineView } from '@whitebank-lending-mvp/core';
import { type EntityManager, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type { RiskGrade } from '../products/risk-grade';
import { Offer } from './offer.entity';

/** UNIQUE (application_id): a violation means a concurrent prepare stored the offer first. */
export const OFFER_APPLICATION_CONSTRAINT = 'offers_application_id_key';

/** What the caller stores: the terms, and the quote's figures as the core returned them. */
export interface NewOffer {
  readonly tenantId: string;
  readonly applicationId: string;
  readonly basis: OfferBasis;
  /** The approve row for `approved_terms`; null for `recommended_terms`. */
  readonly approvalDecisionId: string | null;
  readonly amount: MoneyDecimal;
  readonly tenorMonths: number;
  readonly grade: RiskGrade;
  readonly monthlyAddOnRate: MoneyDecimal;
  readonly processingFeeRate: MoneyDecimal;
  readonly interest: MoneyDecimal;
  readonly totalOfPayments: MoneyDecimal;
  readonly processingFee: MoneyDecimal;
  readonly regularInstalment: MoneyDecimal;
  readonly finalInstalment: MoneyDecimal;
  readonly instalmentCount: number;
  readonly valueDate: string;
  readonly maturityDate: string;
  readonly schedule: readonly OfferScheduleLineView[];
  readonly quoteProvider: string;
  readonly quoteReference: string;
  readonly preparedBy: string;
}

/** Offers are insert-only; there is no update or delete path. */
@Injectable()
export class OffersRepository {
  constructor(@InjectRepository(Offer) private readonly offers: Repository<Offer>) {}

  /**
   * Stores the offer for an application and returns it. A second offer for the
   * application is refused by the database (OFFER_APPLICATION_CONSTRAINT), as is
   * an offer on terms, grade or rates that differ from the records.
   */
  async insertOffer(manager: EntityManager, offer: NewOffer): Promise<Offer> {
    const id = randomUUID();
    // jsonb values are opaque to TypeORM's deep-partial typing, so the row is asserted once here.
    const row = { ...offer, schedule: [...offer.schedule], simulated: true, id } as QueryDeepPartialEntity<Offer>;
    await manager.insert(Offer, row);
    return manager.findOneByOrFail(Offer, { id });
  }

  findByApplicationId(applicationId: string, manager?: EntityManager): Promise<Offer | null> {
    return this.repository(manager).findOneBy({ applicationId });
  }

  findById(id: string, manager?: EntityManager): Promise<Offer | null> {
    return this.repository(manager).findOneBy({ id });
  }

  private repository(manager: EntityManager | undefined): Repository<Offer> {
    return manager ? manager.getRepository(Offer) : this.offers;
  }
}
