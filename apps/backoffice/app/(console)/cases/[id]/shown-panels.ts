import { type ApplicationDetail, ApplicationStatus } from '@whitebank-lending-mvp/core/api';
import { showsDisbursementPanel } from './booking-text';
import { showsOfferPanel } from './offer-text';
import { hasReviewHistory } from './review-summaries';

/** Which of the case page's optional panels this case shows. */
export interface ShownPanels {
  /** The re-check panel: the viewer may re-check at least one simulated service now. */
  readonly recheck: boolean;
  readonly recommendation: boolean;
  readonly approver: boolean;
  readonly reviewHistory: boolean;
  readonly offer: boolean;
  readonly booking: boolean;
  readonly bookingCheck: boolean;
  readonly bookingFailure: boolean;
  readonly disbursement: boolean;
  /** The loan account to show, or null when the case has none. */
  readonly loanAccount: ApplicationDetail['loanAccount'];
  /** The records comparison to show, or null when the case has none. */
  readonly recordsAgree: ApplicationDetail['recordsAgree'];
}

/**
 * The one place that decides which panels the case page renders. The page draws them from this, and the section
 * nav links only to what this says is shown, so the two cannot drift apart.
 */
export function shownPanels(application: ApplicationDetail): ShownPanels {
  return {
    recheck: application.actions.recheck.length > 0,
    recommendation: application.actions.recommend,
    approver: application.actions.decide,
    reviewHistory: hasReviewHistory(application),
    offer: showsOfferPanel(application),
    booking: application.actions.submitBooking,
    bookingCheck: application.status === ApplicationStatus.BookingPendingCheck && application.booking !== null,
    bookingFailure: application.status === ApplicationStatus.BookingFailed,
    disbursement: showsDisbursementPanel(application),
    loanAccount: application.loanAccount,
    recordsAgree: application.recordsAgree,
  };
}
