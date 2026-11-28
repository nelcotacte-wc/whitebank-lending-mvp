import { type ApplicationDetail, ApplicationStatus, type OfferView } from '@whitebank-lending-mvp/core/api';
import { offerInstalmentsText, pesos } from '@whitebank-lending-mvp/ui';
import { termsText } from './review-text';

// The sentences of the acceptance confirmation, built from the offer's decimal strings with the shared pesos
// (never a number), so the figures read the same in the panel and in the confirmation.

/**
 * "₱120,000.00 over 36 months: 35 × ₱5,253.33, then ₱5,253.45. Total of payments ₱189,120.00.
 * Processing fee ₱2,400.00. Simulated e-signature."
 */
export function acceptanceConfirmationText(
  offer: Pick<
    OfferView,
    'amount' | 'tenorMonths' | 'regularInstalment' | 'finalInstalment' | 'instalmentCount' | 'totalOfPayments' | 'processingFee'
  >,
): string {
  return [
    `${termsText(offer.amount, offer.tenorMonths)}: ${offerInstalmentsText(offer)}.`,
    `Total of payments ${pesos(offer.totalOfPayments)}.`,
    `Processing fee ${pesos(offer.processingFee)}.`,
    'Simulated e-signature.',
  ].join(' ');
}

/** "Differs from the request (₱200,000.00 over 24 months)." for the confirmation; null when the offer is what was requested. */
export function differsFromRequestText(difference: OfferView['differenceFromRequest']): string | null {
  return difference === null
    ? null
    : `Differs from the request (${termsText(difference.requestedAmount, difference.requestedTenorMonths)}).`;
}

/**
 * Whether the case page has an offer section: an approved or auto-approved case (to prepare the offer, or to say
 * it is not prepared yet) and any case that has an offer or an acceptance, which read-only from OFFER_ACCEPTED on.
 */
export function showsOfferPanel(application: Pick<ApplicationDetail, 'status' | 'offer' | 'acceptance'>): boolean {
  return (
    application.status === ApplicationStatus.AutoApproved ||
    application.status === ApplicationStatus.Approved ||
    Boolean(application.offer) ||
    Boolean(application.acceptance)
  );
}
