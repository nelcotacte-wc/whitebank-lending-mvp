import { ApproverDecisionKind } from '@whitebank-lending-mvp/core';
import type { EntityManager } from 'typeorm';
import { RecordedRowNotFoundError, recordedRowId } from '../application-lifecycle/recorded-row';
import type { TransitionGuard } from '../application-lifecycle/transitions';
import { findCurrentDecisionRecord } from '../decisioning/decision-records.repository';
import { findApprovalAuthority } from '../staff/approval-authorities.repository';
import type { ApprovalAuthority } from '../staff/approval-authority.entity';
import { ApprovalDecision } from './approval-decision.entity';
import { checkApproverDecision, type DecisionBasis } from './approver-decision-rules';
import { Recommendation } from './recommendation.entity';

const DECISION_NOT_RECORDED = "A case leaves RECOMMENDED only with the actor's own decision recorded first";

/**
 * The guard's re-read did not find the actor's own decision against the newest
 * recommendation. Normally a coding mistake in the caller, but a newer
 * recommendation committed between the insert and the guard's read produces it
 * too, so the service tells the two apart by the case version (it is a plain
 * Error to every other caller).
 */
export class DecisionNotRecordedError extends RecordedRowNotFoundError {
  constructor() {
    super(DECISION_NOT_RECORDED);
    this.name = 'DecisionNotRecordedError';
  }
}

/** The rows of a decision as stored, so the caller can copy the recommendation's terms and the authority's id. */
export interface LoadedDecisionBasis extends DecisionBasis {
  readonly recommendation: Recommendation;
  readonly authority: ApprovalAuthority | null;
}

/**
 * Reads, in the caller's transaction, what an approver decision is checked
 * against: the application's newest recommendation (highest sequence), its
 * current decision record (its newest) and the approver's own authority row (a plain read, no row
 * lock: authorities change only by migration). A case in RECOMMENDED always
 * has a recommendation and a record, so a missing one is a defect, not a user
 * error.
 */
export async function loadDecisionBasis(
  manager: EntityManager,
  application: { readonly id: string; readonly tenantId: string },
  approverId: string,
): Promise<LoadedDecisionBasis> {
  const recommendation = await manager.findOne(Recommendation, {
    where: { applicationId: application.id },
    order: { sequence: 'DESC' },
  });
  if (!recommendation) {
    throw new Error('A recommended case has no recommendation');
  }
  const record = await findCurrentDecisionRecord(manager, application.id);
  if (!record) {
    throw new Error('The case has no decision record');
  }
  const authority = await findApprovalAuthority(manager, application.tenantId, approverId);
  return { recommendation, record, authority };
}

/**
 * The guard on the three moves out of RECOMMENDED (design D1, D3), run inside
 * the move's transaction. The service inserts the decision just before the
 * move, so this checks that the newest recommendation has the actor's own
 * decision of this kind recorded, then repeats the rules of
 * `checkApproverDecision` at the one place every move passes through: not the
 * recommender (all three), and for an approval, a recommendation that is not a
 * decline, a case that is approvable and an authority that covers the amount
 * and grade. A move without its decision recorded is a coding mistake in the
 * caller, so it is a plain Error.
 *
 * @throws SelfApprovalNotAllowedError (403) when the actor made the recommendation.
 * @throws NotApprovableError (409) when approving a decision to decline, or a case that is not approvable.
 * @throws AuthorityExceededError (403) when the actor's authority does not cover the amount and grade.
 */
function guardFor(kind: ApproverDecisionKind): TransitionGuard {
  return async ({ manager, application, actor, changes }) => {
    if (actor.type !== 'staff') {
      throw new Error('Only a staff approver moves a case out of RECOMMENDED');
    }
    const basis = await loadDecisionBasis(manager, application, actor.userId);
    // The row this transaction inserted, by id: under a race the other approver's committed row for the
    // same recommendation is visible too, and must not be mistaken for ours (the version check then refuses the loser).
    const recorded = await manager.findOneBy(ApprovalDecision, {
      id: recordedRowId(changes, 'approvalDecisionId', DECISION_NOT_RECORDED),
      applicationId: application.id,
      recommendationId: basis.recommendation.id,
    });
    if (!recorded || recorded.approverId !== actor.userId || recorded.decision !== kind) {
      throw new DecisionNotRecordedError();
    }
    checkApproverDecision(kind, basis, actor.userId);
  };
}

export const approvalGuard: TransitionGuard = guardFor(ApproverDecisionKind.Approve);
export const declineGuard: TransitionGuard = guardFor(ApproverDecisionKind.Decline);
export const returnGuard: TransitionGuard = guardFor(ApproverDecisionKind.Return);
