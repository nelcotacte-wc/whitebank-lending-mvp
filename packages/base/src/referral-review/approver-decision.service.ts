import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  ApplicationStatus,
  ApproverDecisionKind,
  type ApproverDecisionRequest,
  ConcurrentUpdateError,
  formatAmountOrNull,
  InvalidStatusTransitionError,
  NotFoundError,
  type Principal,
  RoleNotAllowedError,
  ValidationFailedError,
} from '@whitebank-lending-mvp/core';
import { DataSource, QueryFailedError } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { caseOutsideViewDetail, isInCaseView } from '../applications/case-views';
import { assertReplay, isUniqueViolationOn } from '../idempotency';
import type { ApprovalDecision } from './approval-decision.entity';
import {
  APPROVAL_DECISION_KEY_CONSTRAINT,
  ApprovalDecisionsRepository,
  type NewApprovalDecision,
} from './approval-decisions.repository';
import { approverDecisionFingerprint } from './approver-decision-fingerprint';
import { approverDecisionReason } from './approver-decision-reason';
import { DecisionNotRecordedError, type LoadedDecisionBasis, loadDecisionBasis } from './approver-decision-guard';
import { checkApproverDecision, validateApproverDecision } from './approver-decision-rules';
import { trimmedNote } from './approvability';

/** The status each decision moves a RECOMMENDED case to. */
const TARGET_STATUS: Readonly<Record<ApproverDecisionKind, ApplicationStatus>> = {
  approve: ApplicationStatus.Approved,
  decline: ApplicationStatus.Declined,
  return: ApplicationStatus.Referred,
};

/** SQLSTATE check_violation: how approval_decisions_guard_insert refuses a decision that breaks a rule. */
const CHECK_VIOLATION = '23514';

/**
 * The two ways a case that moved on between the basis read and the insert shows
 * up: the database trigger refusing the decision because its recommendation is
 * no longer the newest (check_violation), or the transition guard's re-read
 * finding no decision of the actor's against the now-newest recommendation.
 * Deliberately narrow: the caller must also confirm the case version changed,
 * and anything else is rethrown as the defect it is.
 */
function isStaleRecommendationRefusal(error: unknown): boolean {
  if (error instanceof DecisionNotRecordedError) {
    return true;
  }
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  return (error.driverError as { code?: string } | undefined)?.code === CHECK_VIOLATION;
}

/** Ids only: the read side builds ApplicationDetail from them. */
export interface ApproverDecisionResult {
  readonly applicationId: string;
  /** What was decided: the controller reads a return back without the case-view filter (design D7). */
  readonly decision: ApproverDecisionKind;
  /** The stored decision's id: the read after a return checks it is still the case's latest move (design D7). */
  readonly approvalDecisionId: string;
  /** True when the Idempotency-Key had already created this decision (the controller answers 200 with the replay header). */
  readonly replayed: boolean;
}

/**
 * An approver's decision on a RECOMMENDED case (AIM-5, design D1, D3, D6).
 * The checks before the transaction (key, case, version, status, body) give
 * fast, clear answers. One transaction then reads the newest recommendation
 * and the approver's authority, runs the self and authority checks, stores
 * the decision and moves the case with its history entry. The version check
 * and the unique key are what hold under concurrency; the database trigger on
 * approval_decisions refuses a decision this service should never write.
 */
@Injectable()
export class ApproverDecisionService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly applications: ApplicationsRepository,
    private readonly lifecycle: ApplicationLifecycle,
    private readonly approvals: ApprovalDecisionsRepository,
  ) {}

  /**
   * Check order (the first failure answers): the key (replay or reuse), the
   * case in the caller's tenant and view, its version, its status, the body
   * (422), then in the transaction the recommender (all three decisions) and,
   * for an approval, a recommendation that is not a decline, approvability and
   * the authority.
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, for another case or body.
   * @throws NotFoundError (404) for an unknown case or one in another tenant.
   * @throws RoleNotAllowedError (403) when the case is outside the caller's view.
   * @throws ConcurrentUpdateError (409) when the case version is not `request.version`, or another decision won
   *   (including a newer recommendation landing after the basis was read).
   * @throws InvalidStatusTransitionError (409) when the case is at the current version but not RECOMMENDED.
   * @throws ValidationFailedError (422) for a decline without a reason code and note, a return without a note, or a reason code on an approval or return.
   * @throws SelfApprovalNotAllowedError (403) when the caller made the current recommendation.
   * @throws NotApprovableError (409) when approving a recommendation to decline or a case that is no longer approvable.
   * @throws AuthorityExceededError (403) when the caller's authority does not cover the amount and grade.
   */
  async decide(
    principal: Principal,
    applicationId: string,
    request: ApproverDecisionRequest,
    idempotencyKey: string,
  ): Promise<ApproverDecisionResult> {
    const fingerprint = approverDecisionFingerprint(applicationId, request);
    const existing = await this.approvals.findByIdempotencyKey(principal.tenantId, idempotencyKey);
    if (existing) {
      return this.answerForExistingKey(existing, principal, fingerprint);
    }

    const application = await this.loadDecidable(principal, applicationId, request);
    const fieldErrors = validateApproverDecision(request);
    if (fieldErrors.length > 0) {
      throw new ValidationFailedError(fieldErrors);
    }

    try {
      const approvalDecisionId = await this.dataSource.transaction(async (manager) => {
        const basis = await loadDecisionBasis(manager, application, principal.userId);
        checkApproverDecision(request.decision, basis, principal.userId);

        const decision = this.decisionToStore(application, request, basis, principal.userId, idempotencyKey, fingerprint);
        const stored = await this.approvals.record(manager, decision);
        await this.lifecycle.move(manager, {
          applicationId,
          tenantId: principal.tenantId,
          from: ApplicationStatus.Recommended,
          to: TARGET_STATUS[request.decision],
          actor: { type: 'staff', userId: principal.userId, role: principal.role },
          expectedVersion: request.version,
          reason: approverDecisionReason({
            decision: stored.decision,
            amount: formatAmountOrNull(stored.amount),
            tenorMonths: stored.tenorMonths,
            grade: stored.grade,
            authorityMaxAmount: formatAmountOrNull(stored.authorityMaxAmount),
            authorityGrades: stored.authorityGrades,
            reasonCode: stored.reasonCode,
            note: stored.note,
          }),
          changes: {
            before: { status: ApplicationStatus.Recommended },
            after: {
              status: TARGET_STATUS[request.decision],
              approvalDecisionId: stored.id,
              recommendationId: stored.recommendationId,
              decision: stored.decision,
              amount: formatAmountOrNull(stored.amount),
              tenorMonths: stored.tenorMonths,
              grade: stored.grade,
              authorityMaxAmount: formatAmountOrNull(stored.authorityMaxAmount),
              authorityGrades: stored.authorityGrades === null ? null : stored.authorityGrades.join(','),
              reasonCode: stored.reasonCode,
            },
          },
        });
        return stored.id;
      });
      return { applicationId, decision: request.decision, approvalDecisionId, replayed: false };
    } catch (error) {
      if (isUniqueViolationOn(error, [APPROVAL_DECISION_KEY_CONSTRAINT])) {
        return this.resolveConflict(principal, idempotencyKey, fingerprint);
      }
      if (isStaleRecommendationRefusal(error) && (await this.caseMovedOn(principal, applicationId, request.version))) {
        throw new ConcurrentUpdateError();
      }
      throw error;
    }
  }

  /**
   * True when the case is no longer at `version` (or is gone). Read after the
   * transaction has rolled back, so it sees what the other writer committed.
   */
  private async caseMovedOn(principal: Principal, applicationId: string, version: number): Promise<boolean> {
    const current = await this.applications.findByIdInTenant(applicationId, principal.tenantId);
    return current === null || current.version !== version;
  }

  /** A same-user, same-body repeat is a replay; anything else reusing the key is refused. */
  private answerForExistingKey(
    existing: ApprovalDecision,
    principal: Principal,
    fingerprint: string,
  ): ApproverDecisionResult {
    assertReplay(
      { userId: existing.approverId, fingerprint: existing.requestFingerprint },
      { userId: principal.userId, fingerprint },
    );
    return {
      applicationId: existing.applicationId,
      decision: existing.decision,
      approvalDecisionId: existing.id,
      replayed: true,
    };
  }

  /** A unique violation on the key means a concurrent writer used it first: this is a replay, or a reused key. */
  private async resolveConflict(
    principal: Principal,
    idempotencyKey: string,
    fingerprint: string,
  ): Promise<ApproverDecisionResult> {
    const byKey = await this.approvals.findByIdempotencyKey(principal.tenantId, idempotencyKey);
    if (!byKey) {
      // The only unique constraint we named is the key, so the row must exist; anything else is a defect.
      throw new Error('A unique violation on the idempotency key left no decision to compare with');
    }
    return this.answerForExistingKey(byKey, principal, fingerprint);
  }

  /** The case, only if it is visible to the caller, at the version the page was rendered from and RECOMMENDED (design D3: version first). */
  private async loadDecidable(
    principal: Principal,
    applicationId: string,
    request: ApproverDecisionRequest,
  ): Promise<Application> {
    const application = await this.applications.findByIdInTenant(applicationId, principal.tenantId);
    if (!application) {
      throw new NotFoundError();
    }
    if (!isInCaseView(principal.role, application.status)) {
      throw new RoleNotAllowedError(principal.role, caseOutsideViewDetail(principal.role));
    }
    if (application.version !== request.version) {
      throw new ConcurrentUpdateError();
    }
    if (application.status !== ApplicationStatus.Recommended) {
      throw new InvalidStatusTransitionError(application.status, TARGET_STATUS[request.decision]);
    }
    return application;
  }

  /**
   * What to store. An approval copies the recommendation's terms (the
   * approver can't change them), the decision record's grade and the authority
   * as read in this transaction (G-23); a decline or a return stores none of
   * them. The caller has already run `checkApproverDecision`, so an approval
   * here has a recommendation with terms, a grade and an authority.
   */
  private decisionToStore(
    application: Application,
    request: ApproverDecisionRequest,
    basis: LoadedDecisionBasis,
    approverId: string,
    idempotencyKey: string,
    requestFingerprint: string,
  ): NewApprovalDecision {
    const base = {
      tenantId: application.tenantId,
      applicationId: application.id,
      recommendationId: basis.recommendation.id,
      approverId,
      decision: request.decision,
      reasonCode: request.reasonCode ?? null,
      note: trimmedNote(request.note),
      idempotencyKey,
      requestFingerprint,
    };
    if (request.decision !== ApproverDecisionKind.Approve) {
      return {
        ...base,
        amount: null,
        tenorMonths: null,
        grade: null,
        authorityId: null,
        authorityMaxAmount: null,
        authorityGrades: null,
      };
    }
    const { recommendation, record, authority } = basis;
    if (recommendation.amount === null || recommendation.tenorMonths === null || record.grade === null || authority === null) {
      throw new Error('An approval needs the recommendation terms, the grade and the approver authority');
    }
    return {
      ...base,
      amount: recommendation.amount,
      tenorMonths: recommendation.tenorMonths,
      grade: record.grade,
      authorityId: authority.id,
      authorityMaxAmount: authority.maxAmount,
      authorityGrades: authority.grades,
    };
  }
}
