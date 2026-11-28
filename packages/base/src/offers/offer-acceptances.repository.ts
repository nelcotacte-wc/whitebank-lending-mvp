import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { OfferAcceptance } from './offer-acceptance.entity';

/** UNIQUE (tenant_id, idempotency_key): a violation means the key was used before. */
export const OFFER_ACCEPTANCE_KEY_CONSTRAINT = 'offer_acceptances_tenant_id_idempotency_key_key';
/** UNIQUE (application_id): a violation means the application was already accepted. */
export const OFFER_ACCEPTANCE_APPLICATION_CONSTRAINT = 'offer_acceptances_application_id_key';
/** UNIQUE (offer_id): a violation means the offer was already accepted. */
export const OFFER_ACCEPTANCE_OFFER_CONSTRAINT = 'offer_acceptances_offer_id_key';

/** What the caller records. The id, the two constant flags and the timestamp are set here or by the database. */
export interface NewOfferAcceptance {
  readonly tenantId: string;
  readonly applicationId: string;
  readonly offerId: string;
  /** What the e-signature service was asked to sign, stored exactly as sent. */
  readonly documentReference: string;
  readonly documentFingerprint: string;
  readonly recordedBy: string;
  readonly signatureReference: string;
  readonly signatureProvider: string;
  readonly signedAt: Date;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
}

/** Acceptances are insert-only; there is no update or delete path. */
@Injectable()
export class OfferAcceptancesRepository {
  constructor(@InjectRepository(OfferAcceptance) private readonly acceptances: Repository<OfferAcceptance>) {}

  /**
   * Stores the acceptance in the caller's transaction and returns it. The
   * database refuses a second acceptance for the application, the offer or the
   * key, and an offer that belongs to another application.
   */
  async record(manager: EntityManager, acceptance: NewOfferAcceptance): Promise<OfferAcceptance> {
    const id = randomUUID();
    await manager.insert(OfferAcceptance, { ...acceptance, borrowerAccepted: true, simulated: true, id });
    return manager.findOneByOrFail(OfferAcceptance, { id });
  }

  findByApplicationId(applicationId: string, manager?: EntityManager): Promise<OfferAcceptance | null> {
    return this.repository(manager).findOneBy({ applicationId });
  }

  /** The acceptance a key already created, if any (idempotent replay). */
  findByIdempotencyKey(tenantId: string, idempotencyKey: string, manager?: EntityManager): Promise<OfferAcceptance | null> {
    return this.repository(manager).findOneBy({ tenantId, idempotencyKey });
  }

  private repository(manager: EntityManager | undefined): Repository<OfferAcceptance> {
    return manager ? manager.getRepository(OfferAcceptance) : this.acceptances;
  }
}
