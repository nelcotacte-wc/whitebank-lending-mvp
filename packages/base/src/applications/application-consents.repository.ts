import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ConsentChannel, ConsentType } from '@whitebank-lending-mvp/core';
import { type EntityManager, Repository } from 'typeorm';
import { ApplicationConsent } from './application-consent.entity';

export interface NewConsent {
  readonly consentType: ConsentType;
  readonly textVersion: string;
  readonly channel: ConsentChannel;
}

/** Consents are insert-only; there is no update or delete path. */
@Injectable()
export class ApplicationConsentsRepository {
  constructor(@InjectRepository(ApplicationConsent) private readonly consents: Repository<ApplicationConsent>) {}

  /** Records the consents in the caller's transaction. A repeated type is refused by the database. */
  async recordAll(
    manager: EntityManager,
    context: { readonly tenantId: string; readonly applicationId: string; readonly recordedBy: string },
    consents: readonly NewConsent[],
  ): Promise<void> {
    if (consents.length === 0) {
      return;
    }
    await manager.insert(
      ApplicationConsent,
      consents.map((consent) => ({ ...consent, ...context, id: randomUUID() })),
    );
  }

  listForApplication(applicationId: string): Promise<ApplicationConsent[]> {
    return this.consents.find({ where: { applicationId }, order: { consentType: 'ASC' } });
  }
}
