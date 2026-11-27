/**
 * The closed set of application statuses (mvp-definition §4). The database
 * CHECK on applications.status lists the same values, so a later slice adds
 * transitions, never a status. Persisted as these strings.
 */
export const ApplicationStatus = {
  Draft: 'DRAFT',
  Submitted: 'SUBMITTED',
  AutoApproved: 'AUTO_APPROVED',
  AutoDeclined: 'AUTO_DECLINED',
  Referred: 'REFERRED',
  Recommended: 'RECOMMENDED',
  Approved: 'APPROVED',
  Declined: 'DECLINED',
  OfferAccepted: 'OFFER_ACCEPTED',
  BookingPendingCheck: 'BOOKING_PENDING_CHECK',
  Booked: 'BOOKED',
  BookingFailed: 'BOOKING_FAILED',
  Disbursed: 'DISBURSED',
} as const;
export type ApplicationStatus = (typeof ApplicationStatus)[keyof typeof ApplicationStatus];

export const APPLICATION_STATUSES: readonly ApplicationStatus[] = Object.values(ApplicationStatus);

/** Plain staff wording for each status. */
export const APPLICATION_STATUS_LABELS: Readonly<Record<ApplicationStatus, string>> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  AUTO_APPROVED: 'Auto-approved',
  AUTO_DECLINED: 'Auto-declined',
  REFERRED: 'Referred for review',
  RECOMMENDED: 'Recommended',
  APPROVED: 'Approved',
  DECLINED: 'Declined',
  OFFER_ACCEPTED: 'Offer accepted',
  BOOKING_PENDING_CHECK: 'Booking pending check',
  BOOKED: 'Booked',
  BOOKING_FAILED: 'Booking failed',
  DISBURSED: 'Disbursed',
};

/**
 * Statuses that end an application's life for the purpose of "one open
 * application per applicant and product" (A-31). WITHDRAWN joins in AIM-15.
 */
const CLOSED_STATUSES: readonly ApplicationStatus[] = [
  ApplicationStatus.AutoDeclined,
  ApplicationStatus.Declined,
  ApplicationStatus.Booked,
  ApplicationStatus.Disbursed,
];

/** Every status except AUTO_DECLINED, DECLINED, BOOKED and DISBURSED. */
export const OPEN_APPLICATION_STATUSES: readonly ApplicationStatus[] = APPLICATION_STATUSES.filter(
  (status) => !CLOSED_STATUSES.includes(status),
);

export function isApplicationStatus(value: unknown): value is ApplicationStatus {
  return typeof value === 'string' && (APPLICATION_STATUSES as readonly string[]).includes(value);
}
