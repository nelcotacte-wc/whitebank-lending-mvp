// The ids of the case page's section headings: the panels set them. This file
// holds only the strings, so a server component and the client panels can both import it.

export const SECTION_IDS = {
  recheck: 'recheck-heading',
  recommendation: 'recommendation-heading',
  approver: 'approver-heading',
  review: 'review-heading',
  offer: 'offer-heading',
  booking: 'booking-heading',
  bookingCheck: 'booking-check-heading',
  bookingFailure: 'booking-failure-heading',
  disbursement: 'disbursement-heading',
  loanAccount: 'loan-account-heading',
  recordsAgree: 'records-agree-heading',
  decision: 'decision-heading',
  history: 'history-heading',
} as const;
