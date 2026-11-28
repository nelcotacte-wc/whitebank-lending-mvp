import { type AcceptOfferRequest, formatAmount } from '@whitebank-lending-mvp/core';
import { fingerprintOf } from '../idempotency';
import type { Offer } from './offer.entity';

/**
 * SHA-256 of `{ applicationId, body }` as canonical JSON (design D6). The same key on another case is
 * a different request; the same case and body is a replay.
 */
export function offerAcceptanceFingerprint(applicationId: string, request: AcceptOfferRequest): string {
  return fingerprintOf({
    applicationId: applicationId.toLowerCase(),
    body: { version: request.version, borrowerAccepted: request.borrowerAccepted },
  });
}

/**
 * SHA-256 of the offer's figures, the `documentFingerprint` the e-signature service signs (design D5):
 * the terms, rates, interest, total, fee, instalments and the quote's reference, amounts as two-decimal
 * strings and rates as four-decimal strings. The same offer always gives the same value.
 */
export function offerDocumentFingerprint(offer: Offer): string {
  return fingerprintOf({
    offerId: offer.id,
    amount: formatAmount(offer.amount),
    tenorMonths: offer.tenorMonths,
    monthlyAddOnRate: offer.monthlyAddOnRate.toFixed(4),
    processingFeeRate: offer.processingFeeRate.toFixed(4),
    interest: formatAmount(offer.interest),
    totalOfPayments: formatAmount(offer.totalOfPayments),
    processingFee: formatAmount(offer.processingFee),
    regularInstalment: formatAmount(offer.regularInstalment),
    finalInstalment: formatAmount(offer.finalInstalment),
    instalmentCount: offer.instalmentCount,
    quoteReference: offer.quoteReference,
  });
}
