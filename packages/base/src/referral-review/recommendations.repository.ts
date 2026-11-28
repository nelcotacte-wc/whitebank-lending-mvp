import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { MoneyDecimal, RecommendDecision, ReviewReasonCode } from '@whitebank-lending-mvp/core';
import { type EntityManager, Repository } from 'typeorm';
import { Recommendation } from './recommendation.entity';

/** UNIQUE (tenant_id, idempotency_key): a violation means the key was used before. */
export const RECOMMENDATION_KEY_CONSTRAINT = 'recommendations_tenant_id_idempotency_key_key';
/** UNIQUE (application_id, sequence): a violation means two writers claimed one number. */
export const RECOMMENDATION_SEQUENCE_CONSTRAINT = 'recommendations_application_id_sequence_key';

/** What the caller decides. The id, sequence and timestamp are set here or by the database. */
export interface NewRecommendation {
  readonly tenantId: string;
  readonly applicationId: string;
  readonly recommenderId: string;
  readonly decision: RecommendDecision;
  /** Null for a decline. */
  readonly amount: MoneyDecimal | null;
  readonly tenorMonths: number | null;
  readonly matchesAutomated: boolean;
  readonly reasonCode: ReviewReasonCode | null;
  readonly note: string | null;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
}

/** Recommendations are insert-only; there is no update or delete path. */
@Injectable()
export class RecommendationsRepository {
  constructor(@InjectRepository(Recommendation) private readonly recommendations: Repository<Recommendation>) {}

  /**
   * Stores the recommendation with the next sequence for the application, in the
   * caller's transaction, and returns it. A recommendation is only added from
   * REFERRED under the version check; the unique keys on (application_id,
   * sequence) and the idempotency key refuse a second writer.
   */
  async append(manager: EntityManager, recommendation: NewRecommendation): Promise<Recommendation> {
    const id = randomUUID();
    await manager.query(
      `INSERT INTO recommendations
         (id, tenant_id, application_id, sequence, recommender_id, decision, amount, tenor_months,
          matches_automated, reason_code, note, idempotency_key, request_fingerprint)
       SELECT $1::uuid, $2::uuid, $3::uuid, COALESCE(MAX(sequence), 0) + 1, $4::uuid, $5::text, $6::numeric, $7::integer,
              $8::boolean, $9::text, $10::text, $11::uuid, $12::text
       FROM recommendations WHERE application_id = $3::uuid`,
      [
        id,
        recommendation.tenantId,
        recommendation.applicationId,
        recommendation.recommenderId,
        recommendation.decision,
        recommendation.amount?.toFixed(2) ?? null,
        recommendation.tenorMonths,
        recommendation.matchesAutomated,
        recommendation.reasonCode,
        recommendation.note,
        recommendation.idempotencyKey,
        recommendation.requestFingerprint,
      ],
    );
    return manager.findOneByOrFail(Recommendation, { id });
  }

  /** The current recommendation: the one with the highest sequence. */
  findNewestForApplication(applicationId: string, manager?: EntityManager): Promise<Recommendation | null> {
    return this.repository(manager).findOne({ where: { applicationId }, order: { sequence: 'DESC' } });
  }

  /** Newest first, so the first entry is the current recommendation. */
  listNewestFirst(applicationId: string, manager?: EntityManager): Promise<Recommendation[]> {
    return this.repository(manager).find({ where: { applicationId }, order: { sequence: 'DESC' } });
  }

  /** The recommendation a key already created, if any (idempotent replay). */
  findByIdempotencyKey(tenantId: string, idempotencyKey: string, manager?: EntityManager): Promise<Recommendation | null> {
    return this.repository(manager).findOneBy({ tenantId, idempotencyKey });
  }

  private repository(manager: EntityManager | undefined): Repository<Recommendation> {
    return manager ? manager.getRepository(Recommendation) : this.recommendations;
  }
}
