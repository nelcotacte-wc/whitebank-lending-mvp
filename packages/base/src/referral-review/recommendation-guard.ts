import { NotApprovableError, RecommendDecision } from '@whitebank-lending-mvp/core';
import type { TransitionGuard } from '../application-lifecycle/transitions';
import { findCurrentDecisionRecord } from '../decisioning/decision-records.repository';
import { approvabilityOf } from './approvability';
import { Recommendation } from './recommendation.entity';

/**
 * The guard on REFERRED to RECOMMENDED (design D1), run inside the move's
 * transaction. The service inserts the recommendation just before the move, so
 * the newest recommendation of the case must be the actor's own, and an
 * approval or counter-offer must still pass `approvabilityOf` on the case's
 * current decision record (its newest). This repeats the service's checks at the one place every
 * move passes through. A missing recommendation is a coding mistake in the
 * caller, not something a user can cause, so it is a plain Error.
 *
 * @throws NotApprovableError (409) when the recommendation is not a decline and the case is not approvable.
 */
export const recommendationGuard: TransitionGuard = async ({ manager, application, actor }) => {
  const recommendation = await manager.findOne(Recommendation, {
    where: { applicationId: application.id },
    order: { sequence: 'DESC' },
  });
  if (!recommendation || actor.type !== 'staff' || recommendation.recommenderId !== actor.userId) {
    throw new Error("A case moves to RECOMMENDED only with the actor's own recommendation recorded first");
  }
  if (recommendation.decision === RecommendDecision.Decline) {
    return;
  }
  const record = await findCurrentDecisionRecord(manager, application.id);
  if (!record) {
    throw new Error('The case has no decision record');
  }
  const verdict = approvabilityOf(record);
  if (!verdict.approvable) {
    throw new NotApprovableError(verdict.detail);
  }
};
