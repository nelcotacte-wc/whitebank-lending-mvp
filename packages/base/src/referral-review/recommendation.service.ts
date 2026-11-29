import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  ApplicationStatus,
  ConcurrentUpdateError,
  formatAmountOrNull,
  InvalidStatusTransitionError,
  NotApprovableError,
  NotFoundError,
  type Principal,
  RecommendDecision,
  type RecommendRequest,
  REVIEW_MESSAGES,
  RoleNotAllowedError,
  toDecimal,
  ValidationFailedError,
} from '@whitebank-lending-mvp/core';
import { DataSource } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { caseOutsideViewDetail, isInCaseView } from '../applications/case-views';
import { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { assertReplay, isUniqueViolationOn } from '../idempotency';
import { ProductsRepository } from '../products/products.repository';
import { approvabilityOf, recommendedTermsOf, trimmedNote, validateRecommendation } from './approvability';
import type { Recommendation } from './recommendation.entity';
import { recommendationFingerprint } from './recommendation-fingerprint';
import { recommendationReason } from './recommendation-reason';
import {
  type NewRecommendation,
  RECOMMENDATION_KEY_CONSTRAINT,
  RECOMMENDATION_SEQUENCE_CONSTRAINT,
  RecommendationsRepository,
} from './recommendations.repository';

/** Ids only: the read side builds ApplicationDetail from them. */
export interface RecommendResult {
  readonly applicationId: string;
  /** True when the Idempotency-Key had already created this recommendation (the controller answers 200 with the replay header). */
  readonly replayed: boolean;
}

/**
 * A loan officer's recommendation on a REFERRED case (AIM-4, design D1, D2, D6).
 * The checks before the transaction give fast, clear answers; one transaction
 * then stores the recommendation and moves the case to RECOMMENDED with the
 * history entry. The version check and the unique keys are what hold under
 * concurrency: the pre-checks only choose the message.
 */
@Injectable()
export class RecommendationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly applications: ApplicationsRepository,
    private readonly lifecycle: ApplicationLifecycle,
    private readonly decisions: DecisionRecordsRepository,
    private readonly products: ProductsRepository,
    private readonly recommendations: RecommendationsRepository,
  ) {}

  /**
   * Check order (the first failure answers): the key (replay or reuse), the
   * case in the caller's tenant and view, its version, its status, the body
   * against the stored case and product (422), approvability (409), then
   * "no recommended terms to approve" (422).
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, for another case or body.
   * @throws NotFoundError (404) for an unknown case or one in another tenant.
   * @throws RoleNotAllowedError (403) when the case is outside the caller's view.
   * @throws ConcurrentUpdateError (409) when the case version is not `request.version`.
   * @throws InvalidStatusTransitionError (409) when the case is at the current version but not REFERRED.
   * @throws ValidationFailedError (422) for the override rule, the counter-offer bounds, or no recommended terms to approve.
   * @throws NotApprovableError (409) for an approval or counter-offer on a case with no grade, no screening or an unverified identity.
   */
  async recommend(
    principal: Principal,
    applicationId: string,
    request: RecommendRequest,
    idempotencyKey: string,
  ): Promise<RecommendResult> {
    const fingerprint = recommendationFingerprint(applicationId, request);
    const existing = await this.recommendations.findByIdempotencyKey(principal.tenantId, idempotencyKey);
    if (existing) {
      return this.answerForExistingKey(existing, principal, fingerprint);
    }

    const application = await this.loadRecommendable(principal, applicationId, request.version);
    const recommendation = await this.checkedRecommendation(application, request, {
      tenantId: principal.tenantId,
      recommenderId: principal.userId,
      idempotencyKey,
      requestFingerprint: fingerprint,
    });

    try {
      await this.dataSource.transaction(async (manager) => {
        const stored = await this.recommendations.append(manager, recommendation);
        await this.lifecycle.move(manager, {
          applicationId,
          tenantId: principal.tenantId,
          from: ApplicationStatus.Referred,
          to: ApplicationStatus.Recommended,
          actor: { type: 'staff', userId: principal.userId, role: principal.role },
          expectedVersion: request.version,
          reason: recommendationReason({
            decision: recommendation.decision,
            amount: formatAmountOrNull(recommendation.amount),
            tenorMonths: recommendation.tenorMonths,
            reasonCode: recommendation.reasonCode,
            note: recommendation.note,
          }),
          changes: {
            before: { status: ApplicationStatus.Referred },
            after: {
              status: ApplicationStatus.Recommended,
              recommendationId: stored.id,
              recommendation: recommendation.decision,
              amount: formatAmountOrNull(recommendation.amount),
              tenorMonths: recommendation.tenorMonths,
              reasonCode: recommendation.reasonCode,
            },
          },
        });
      });
      return { applicationId, replayed: false };
    } catch (error) {
      if (isUniqueViolationOn(error, [RECOMMENDATION_KEY_CONSTRAINT, RECOMMENDATION_SEQUENCE_CONSTRAINT])) {
        return this.resolveConflict(principal, idempotencyKey, fingerprint);
      }
      throw error;
    }
  }

  /** A same-user, same-body repeat is a replay; anything else reusing the key is refused. */
  private answerForExistingKey(existing: Recommendation, principal: Principal, fingerprint: string): RecommendResult {
    assertReplay(
      { userId: existing.recommenderId, fingerprint: existing.requestFingerprint },
      { userId: principal.userId, fingerprint },
    );
    return { applicationId: existing.applicationId, replayed: true };
  }

  /**
   * A unique violation means a concurrent writer got there first. If it used
   * our key, this is a replay (or a reused key); if it only took the sequence,
   * it moved the case, so ours is a lost race.
   */
  private async resolveConflict(
    principal: Principal,
    idempotencyKey: string,
    fingerprint: string,
  ): Promise<RecommendResult> {
    const byKey = await this.recommendations.findByIdempotencyKey(principal.tenantId, idempotencyKey);
    if (byKey) {
      return this.answerForExistingKey(byKey, principal, fingerprint);
    }
    throw new ConcurrentUpdateError();
  }

  /** The case, only if it is visible to the caller, at the version the page was rendered from and REFERRED (design D2: version first). */
  private async loadRecommendable(principal: Principal, applicationId: string, version: number): Promise<Application> {
    const application = await this.applications.findByIdInTenant(applicationId, principal.tenantId);
    if (!application) {
      throw new NotFoundError();
    }
    if (!isInCaseView(principal.role, application.status)) {
      throw new RoleNotAllowedError(principal.role, caseOutsideViewDetail(principal.role));
    }
    if (application.version !== version) {
      throw new ConcurrentUpdateError();
    }
    if (application.status !== ApplicationStatus.Referred) {
      throw new InvalidStatusTransitionError(application.status, ApplicationStatus.Recommended);
    }
    return application;
  }

  /**
   * Validates the body against the stored case, product and decision record
   * (design D2) and returns what to store: an approval copies the recommended
   * terms, a counter-offer stores the officer's, a decline stores none.
   */
  private async checkedRecommendation(
    application: Application,
    request: RecommendRequest,
    context: Pick<NewRecommendation, 'tenantId' | 'recommenderId' | 'idempotencyKey' | 'requestFingerprint'>,
  ): Promise<NewRecommendation> {
    const record = await this.decisions.findCurrentByApplicationId(application.id);
    if (!record) {
      // A case is created and decided in one transaction, so a case without a record is a defect, not a user error.
      throw new Error('The case has no decision record');
    }
    const product = await this.products.getById(application.loanProductId);
    const recommendedTerms = recommendedTermsOf(record);

    const fieldErrors = validateRecommendation(request, {
      product,
      requestedAmount: application.amount,
      recommendedTerms,
    });
    if (fieldErrors.length > 0) {
      throw new ValidationFailedError(fieldErrors);
    }

    const note = trimmedNote(request.note);
    const base = {
      ...context,
      applicationId: application.id,
      decision: request.decision,
      reasonCode: request.reasonCode ?? null,
      note,
    };

    if (request.decision === RecommendDecision.Decline) {
      return { ...base, amount: null, tenorMonths: null, matchesAutomated: false };
    }

    const verdict = approvabilityOf(record);
    if (!verdict.approvable) {
      throw new NotApprovableError(verdict.detail);
    }

    if (request.decision === RecommendDecision.CounterOffer) {
      // validateRecommendation has required both terms for a counter-offer.
      return {
        ...base,
        amount: toDecimal(request.amount ?? ''),
        tenorMonths: request.tenorMonths ?? null,
        matchesAutomated: false,
      };
    }

    if (recommendedTerms === null || recommendedTerms.amount === null) {
      throw new ValidationFailedError([{ field: 'decision', message: REVIEW_MESSAGES.noRecommendedTerms }]);
    }
    return {
      ...base,
      amount: toDecimal(recommendedTerms.amount),
      tenorMonths: recommendedTerms.tenorMonths,
      matchesAutomated: true,
    };
  }
}
