import { OfferNotAvailableError, REVIEW_MESSAGES } from '@whitebank-lending-mvp/core';
import { RecordedRowNotFoundError, recordedRowId } from '../application-lifecycle/recorded-row';
import type { TransitionGuard } from '../application-lifecycle/transitions';
import { OfferAcceptance } from './offer-acceptance.entity';
import { Offer } from './offer.entity';

const NOT_RECORDED = "A case moves to OFFER_ACCEPTED only with the actor's own acceptance recorded first";

/**
 * The guard on AUTO_APPROVED to OFFER_ACCEPTED and APPROVED to OFFER_ACCEPTED (design D1, D5), run
 * inside the move's transaction. The service inserts the acceptance just before the move, so this
 * checks that the application has an offer and that the acceptance named by the move is the actor's
 * own, for that offer and that application (the database's composite foreign key says the same). A
 * move without its acceptance recorded is a coding mistake in the caller, not something a user can
 * cause, so it is a RecordedRowNotFoundError (a plain Error to every other caller).
 *
 * @throws OfferNotAvailableError (409) when the application has no offer.
 */
export const offerAcceptanceGuard: TransitionGuard = async ({ manager, application, actor, changes }) => {
  if (actor.type !== 'staff') {
    throw new Error('Only a loan officer moves a case to OFFER_ACCEPTED');
  }
  const offer = await manager.findOneBy(Offer, { applicationId: application.id });
  if (!offer) {
    throw new OfferNotAvailableError(REVIEW_MESSAGES.prepareOfferFirst);
  }
  const recorded = await manager.findOneBy(OfferAcceptance, {
    id: recordedRowId(changes, 'acceptanceId', NOT_RECORDED),
    applicationId: application.id,
    offerId: offer.id,
  });
  if (!recorded || recorded.recordedBy !== actor.userId) {
    throw new RecordedRowNotFoundError(NOT_RECORDED);
  }
};
