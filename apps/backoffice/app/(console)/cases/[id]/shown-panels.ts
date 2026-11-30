import { type ApplicationDetail, ApplicationStatus, Role } from '@whitebank-lending-mvp/core/api';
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
 * The one place that decides which panels the case page renders. The Overview draws them from this, so which panels
 * are shown is decided here and nowhere else.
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

/** Which of the shown panels sit in the rail (the viewer's side of the case); the others are information and sit with the information panels. */
export interface RailPanels {
  readonly recheck: boolean;
  readonly recommendation: boolean;
  readonly approver: boolean;
  readonly offer: boolean;
  readonly booking: boolean;
  readonly bookingCheck: boolean;
  readonly bookingFailure: boolean;
  readonly disbursement: boolean;
}

/**
 * The panels that sit in the rail for this viewer. The offer and the disbursement panel are placed by role, not by
 * the API's `actions`: those flip when the viewer's own action succeeds (the offer is accepted, the payout is
 * made), and a panel that changes place remounts and drops the keyboard focus. The `actions` only decide the
 * panels that the action itself removes. Without a role (the session read failed) the `actions` decide.
 */
export function railPanels(application: ApplicationDetail, viewerRole: Role | undefined): RailPanels {
  const panels = shownPanels(application);
  const { actions, status } = application;
  const supervisor = viewerRole === Role.LoanOperationsSupervisor;
  const operations = viewerRole === Role.LoanOperations;
  return {
    recheck: panels.recheck,
    recommendation: panels.recommendation,
    approver: panels.approver,
    offer: panels.offer && (viewerRole === Role.LoanOfficer || actions.prepareOffer || actions.acceptOffer),
    booking: panels.booking,
    bookingCheck: panels.bookingCheck && (actions.checkBooking || supervisor),
    bookingFailure: panels.bookingFailure && (actions.retryBooking || operations),
    disbursement: panels.disbursement && (operations || (status === ApplicationStatus.Booked && actions.retryDisbursement)),
  };
}

/**
 * Whether the viewer has something to do on the case (a panel with an action, or the maker's refusal of the check):
 * then the panel is the next step and no waiting card is needed. A read-only panel the role owns (an accepted
 * offer, a made payout) is not an action. Loan operations own the booking-failure and disbursement panels by role, but
 * they are actions only while the API allows the retry; a refused attempt leaves a read-only panel and the blocked card.
 */
export function hasActionPanel(application: ApplicationDetail, viewerRole: Role | undefined): boolean {
  const rail = railPanels(application, viewerRole);
  const { actions, status } = application;
  const offerAction = actions.prepareOffer || actions.acceptOffer;
  const payoutAction = status === ApplicationStatus.Booked;
  return (
    rail.recheck ||
    rail.recommendation ||
    rail.approver ||
    (rail.offer && offerAction) ||
    rail.booking ||
    rail.bookingCheck ||
    (rail.bookingFailure && actions.retryBooking) ||
    (rail.disbursement && payoutAction && actions.retryDisbursement)
  );
}
