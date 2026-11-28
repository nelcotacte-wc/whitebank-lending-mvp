import type { ApplicationStatus } from './application-status';
import type { ApplicationSummary, ServiceUnavailableCause } from './applications';
import type { OfferScheduleLineView, ReviewActorView } from './review';

// Framework-free types and wording for booking, the booking check, the payout
// and the records-agree view (AIM-7, AIM-8; design D2, D9, D12). The API and
// the staff console both import them, so the same problem reads the same way
// in both. Money is a decimal string (ADR-001 R3); nothing here does arithmetic.

/** A synthetic settlement account: 10 to 16 digits. The API, the database CHECK and the console share this shape. */
export const DESTINATION_ACCOUNT_PATTERN = /^[0-9]{10,16}$/;

// ---------------------------------------------------------------------------
// Requests and results
// ---------------------------------------------------------------------------

/**
 * POST /api/applications/:id/booking (the maker). `version` is the case version the page was
 * rendered from. `destinationAccount` is a synthetic settlement account of 10 to 16 digits.
 */
export interface SubmitBookingRequest {
  readonly version: number;
  readonly destinationAccount: string;
}

/**
 * The body of the booking check, the booking retry and the payout retry (POST
 * /api/applications/:id/booking/check, /booking/retry and /disbursement/retry).
 */
export interface BookingActionRequest {
  readonly version: number;
}

/**
 * What a booking action did, kept on the request's own result so a replay can rebuild it. A
 * check or a retry that finds the payout already made by another request says so in `payout`.
 */
export const BOOKING_PAYOUT_COMPLETED_BY_ANOTHER = 'completed by another request';
export type BookingPayoutNote = typeof BOOKING_PAYOUT_COMPLETED_BY_ANOTHER;

/** The 200 body of submit, check, booking retry and payout retry. */
export interface BookingActionResult {
  readonly applicationId: string;
  /** The status the request's own transaction left the case in. */
  readonly status: ApplicationStatus;
  /** The version the request's own transaction left the case at. */
  readonly version: number;
  /** A submit's outcome is the booking; a check's or a retry's is the attempts it made. */
  readonly outcome: BookingView | readonly BookingAttemptView[];
  /** Set only when the payout inside a check or booking retry was completed by another request. */
  readonly payout?: BookingPayoutNote;
}

// ---------------------------------------------------------------------------
// Differing fields (the staff wording of a mismatch)
// ---------------------------------------------------------------------------

/** The money and term figures compared between the offer, the loan account and the payout. */
export type MismatchFigure =
  | 'principal'
  | 'tenorMonths'
  | 'monthlyAddOnRatePercent'
  | 'processingFeeRatePercent'
  | 'interest'
  | 'totalOfPayments'
  | 'processingFee'
  | 'instalmentCount'
  | 'amount'
  | 'accountNumber'
  | 'destination';

/** The parts of one schedule line that are compared; a due date never is. */
export type MismatchLinePart = 'instalment' | 'principalPart' | 'interestPart';

/**
 * One differing field as stored and returned: a figure, or one part of one schedule line written
 * `schedule.<instalment number>.<part>`, for example `schedule.36.principalPart`.
 */
export type MismatchField = MismatchFigure | `schedule.${number}.${MismatchLinePart}`;

export const MISMATCH_FIGURE_LABELS: Readonly<Record<MismatchFigure, string>> = {
  principal: 'principal',
  tenorMonths: 'tenor',
  monthlyAddOnRatePercent: 'monthly add-on rate',
  processingFeeRatePercent: 'processing fee rate',
  interest: 'interest',
  totalOfPayments: 'total of payments',
  processingFee: 'processing fee',
  instalmentCount: 'number of instalments',
  amount: 'amount',
  accountNumber: 'account number',
  destination: 'destination',
};

export const MISMATCH_LINE_PART_LABELS: Readonly<Record<MismatchLinePart, string>> = {
  instalment: 'instalment amount',
  principalPart: 'principal part',
  interestPart: 'interest part',
};

const SCHEDULE_FIELD = new RegExp(`^schedule\\.([1-9]\\d*)\\.(${Object.keys(MISMATCH_LINE_PART_LABELS).join('|')})$`);

/** True when `value` is a figure key or a `schedule.<n>.<part>` key, so a stored string can be narrowed to MismatchField. */
export function isMismatchField(value: unknown): value is MismatchField {
  return typeof value === 'string' && (Object.hasOwn(MISMATCH_FIGURE_LABELS, value) || SCHEDULE_FIELD.test(value));
}

/** The key of one compared part of one schedule line. */
export function scheduleMismatchField(instalmentNumber: number, part: MismatchLinePart): MismatchField {
  return `schedule.${instalmentNumber}.${part}`;
}

/**
 * Staff wording for a differing field: "interest", "account number", or "instalment 36, principal
 * part". An unknown key reads as itself, so a new figure never hides a difference.
 */
export function mismatchFieldLabel(field: string): string {
  if (Object.hasOwn(MISMATCH_FIGURE_LABELS, field)) return MISMATCH_FIGURE_LABELS[field as MismatchFigure];
  const line = SCHEDULE_FIELD.exec(field);
  if (line?.[1] !== undefined && line[2] !== undefined) {
    return `instalment ${line[1]}, ${MISMATCH_LINE_PART_LABELS[line[2] as MismatchLinePart]}`;
  }
  return field;
}

/** The labels of several differing fields, joined for one line of text, for example "interest, instalment 36, principal part". */
export function mismatchFieldsText(fields: readonly string[]): string {
  return fields.map(mismatchFieldLabel).join(', ');
}

// ---------------------------------------------------------------------------
// Booking and its attempts
// ---------------------------------------------------------------------------

/** What an attempt called: the core (`book`) or the payout service (`disburse`). */
export const BookingAttemptKind = {
  Book: 'book',
  Disburse: 'disburse',
} as const;
export type BookingAttemptKind = (typeof BookingAttemptKind)[keyof typeof BookingAttemptKind];

/** The request that made an attempt. */
export const BookingAttemptRequestKind = {
  Check: 'check',
  BookingRetry: 'booking_retry',
  PayoutRetry: 'payout_retry',
} as const;
export type BookingAttemptRequestKind = (typeof BookingAttemptRequestKind)[keyof typeof BookingAttemptRequestKind];

/** How an attempt ended. Only `unavailable` can be retried. */
export const BookingAttemptOutcome = {
  Succeeded: 'succeeded',
  Unavailable: 'unavailable',
  Rejected: 'rejected',
  Mismatch: 'mismatch',
} as const;
export type BookingAttemptOutcome = (typeof BookingAttemptOutcome)[keyof typeof BookingAttemptOutcome];

/** The outcomes of a failed attempt that a retry cannot fix. */
export const RetryBlockingCause = {
  Rejected: BookingAttemptOutcome.Rejected,
  Mismatch: BookingAttemptOutcome.Mismatch,
} as const;
export type RetryBlockingCause = (typeof RetryBlockingCause)[keyof typeof RetryBlockingCause];

/** One call to the core or the payout service, append-only. Oldest first in `BookingView.attempts`. */
export interface BookingAttemptView {
  /** 1, 2, 3 ... per booking, across both kinds. */
  readonly sequence: number;
  readonly kind: BookingAttemptKind;
  readonly requestKind: BookingAttemptRequestKind;
  readonly outcome: BookingAttemptOutcome;
  /** Set for `unavailable`: "outage" (no account or payout was made) or "timeout" (the outcome is unknown). */
  readonly unavailableCause: ServiceUnavailableCause | null;
  /** Set for `rejected`: the service's code, for example "ALREADY_BOOKED". */
  readonly rejectionCode: string | null;
  /** Set for `mismatch`: the differing fields; use `mismatchFieldsText` to show them. */
  readonly mismatchFields: readonly MismatchField[];
  /** The loan account number the core returned or named, when it did. */
  readonly accountNumber: string | null;
  /** Account principal minus the processing fee. Present on a book attempt that succeeded and on a payout attempt. */
  readonly netAmount: string | null;
  readonly processingFee: string | null;
  /** The disbursement reference, on a payout attempt that succeeded. */
  readonly disbursementReference: string | null;
  /** The amount the payout service paid, as it answered. */
  readonly disbursedAmount: string | null;
  /** What the attempt's transaction left the case in. */
  readonly resultingStatus: ApplicationStatus;
  readonly resultingVersion: number;
  /** The staff user whose request made the attempt. */
  readonly triggeredBy: ReviewActorView;
  /** ISO 8601 instant. */
  readonly createdAt: string;
}

/** The booking of one application: one per case, append-only. */
export interface BookingView {
  readonly id: string;
  readonly maker: ReviewActorView;
  /** Null until a different supervisor checks it. */
  readonly checker: ReviewActorView | null;
  /** The synthetic settlement account the payout goes to; show it labelled "Synthetic". */
  readonly destinationAccount: string;
  /** ISO 8601 instant of the submit. */
  readonly createdAt: string;
  /** ISO 8601 instant of the check; null until then. */
  readonly checkedAt: string | null;
  /** Oldest first. */
  readonly attempts: readonly BookingAttemptView[];
  /**
   * True only for the user who submitted this booking, compared by user id on the server (never by name).
   * The maker never sees the check action; the API refuses it either way (SELF_CHECK_NOT_ALLOWED).
   */
  readonly viewerIsMaker: boolean;
  /** The net proceeds the payout will make from the accepted offer: its amount less the processing fee, e.g. "147000.00". */
  readonly netProceeds: string;
  /** The processing fee of the offer's quote, kept out of the amount, e.g. "3000.00". */
  readonly processingFee: string;
}

// ---------------------------------------------------------------------------
// Loan account, disbursement and records agree
// ---------------------------------------------------------------------------

/** The loan account as the simulated core holds it. */
export interface LoanAccountDetailView {
  /** For example "SIM-LA-" followed by six digits. */
  readonly accountNumber: string;
  readonly principal: string;
  readonly tenorMonths: number;
  /** Percent a month, for example "1.6000". */
  readonly monthlyAddOnRatePercent: string;
  /** Percent of the amount, for example "2.0000". */
  readonly processingFeeRatePercent: string;
  readonly interest: string;
  readonly totalOfPayments: string;
  readonly processingFee: string;
  /** YYYY-MM-DD. */
  readonly valueDate: string;
  readonly maturityDate: string;
  readonly schedule: readonly OfferScheduleLineView[];
  /** For example "Simulated core banking". */
  readonly provider: string;
  readonly simulated: true;
}

/**
 * Why the loan account could not be read: the core did not answer (`outage`, `timeout`), or it answered
 * that it holds no record of the booked account number (`not_found`).
 */
export type LoanAccountUnavailableCause = ServiceUnavailableCause | 'not_found';

/**
 * The loan account read for the case page: the account, or why it could not be read together with
 * the account number that is booked. The case is always returned either way.
 */
export type LoanAccountView =
  | { readonly status: 'available'; readonly account: LoanAccountDetailView }
  | {
      readonly status: 'unavailable';
      readonly cause: LoanAccountUnavailableCause;
      readonly accountNumber: string;
    };

/** The payout once it is made, labelled simulated. */
export interface DisbursementView {
  /** For example "SIM-DB-" followed by six digits. */
  readonly reference: string;
  readonly accountNumber: string;
  /** Net proceeds paid. */
  readonly netAmount: string;
  /** The processing fee deducted from the principal. */
  readonly processingFeeDeducted: string;
  /** The synthetic settlement account that was paid; show it labelled "Synthetic". */
  readonly destinationAccount: string;
  /** ISO 8601 instant. */
  readonly disbursedAt: string;
  /** For example "Simulated disbursement". */
  readonly provider: string;
  readonly simulated: true;
}

/** One field-by-field comparison. `text` reads "Agrees" or "Differs: interest, instalment 36, principal part". */
export interface RecordsComparisonView {
  readonly agrees: boolean;
  readonly differingFields: readonly MismatchField[];
  readonly text: string;
}

/**
 * The three comparisons of a BOOKED or DISBURSED case. `offerAndLoanAccount` is null while the
 * core can't be read; `payoutAndLoanAccount` is null until a payout has been made.
 */
export interface RecordsAgreeView {
  /** The decision or approved terms against the offer: amount and tenor. */
  readonly decisionAndOffer: RecordsComparisonView;
  /** The offer against the loan account: the money figures and every line's parts, never dates. */
  readonly offerAndLoanAccount: RecordsComparisonView | null;
  /** The payout against the account: amount as principal minus fee, account number and destination. */
  readonly payoutAndLoanAccount: RecordsComparisonView | null;
}

/** The comparison as the page words it: "Agrees", or "Differs: " and the differing fields. */
export function recordsComparisonText(differingFields: readonly string[]): string {
  return differingFields.length === 0 ? 'Agrees' : `Differs: ${mismatchFieldsText(differingFields)}`;
}

// ---------------------------------------------------------------------------
// Booking exceptions (GET /api/v1/applications?view=booking-exceptions)
// ---------------------------------------------------------------------------

/** The case-list views the API accepts besides the plain role view. */
export const ApplicationListView = { BookingExceptions: 'booking-exceptions' } as const;
export type ApplicationListView = (typeof ApplicationListView)[keyof typeof ApplicationListView];
export const APPLICATION_LIST_VIEWS: readonly ApplicationListView[] = Object.values(ApplicationListView);

/**
 * Why a case is in the booking exceptions list: a booking that failed, a booked case whose payout failed,
 * or a booked case whose payout was never started.
 */
export const BookingExceptionKind = {
  BookingFailed: 'booking_failed',
  PayoutFailed: 'payout_failed',
  PayoutNotStarted: 'payout_not_started',
} as const;
export type BookingExceptionKind = (typeof BookingExceptionKind)[keyof typeof BookingExceptionKind];

/** The row and case page wording of each exception, defined once so the two never differ. */
export const BOOKING_EXCEPTION_LABELS: Readonly<Record<BookingExceptionKind, string>> = {
  booking_failed: 'Booking failed',
  payout_failed: 'Booked, not yet disbursed',
  payout_not_started: 'Booked, payout not started',
};

/** The attempt's fields that name a failed attempt's cause. */
export interface BookingAttemptCause {
  readonly outcome: BookingAttemptOutcome;
  readonly unavailableCause: ServiceUnavailableCause | null;
  readonly rejectionCode: string | null;
  readonly mismatchFields: readonly string[];
}

/**
 * A failed attempt's cause in one phrase: "outage" or "timeout" for no answer, "rejected (ALREADY_BOOKED)"
 * for a refusal, "mismatch (interest, instalment 3, principal part)" for an answer that differs.
 */
export function bookingAttemptCauseText(attempt: BookingAttemptCause): string {
  switch (attempt.outcome) {
    case BookingAttemptOutcome.Unavailable:
      return attempt.unavailableCause ?? 'unavailable';
    case BookingAttemptOutcome.Rejected:
      return attempt.rejectionCode === null ? 'rejected' : `rejected (${attempt.rejectionCode})`;
    case BookingAttemptOutcome.Mismatch:
      return attempt.mismatchFields.length === 0 ? 'mismatch' : `mismatch (${mismatchFieldsText(attempt.mismatchFields)})`;
    case BookingAttemptOutcome.Succeeded:
      return 'succeeded';
  }
}

/** The latest failed attempt behind an exception, with its cause in staff words. */
export interface BookingExceptionCauseView extends BookingAttemptCause {
  readonly text: string;
}

/** What a booking exceptions row adds to a case summary. */
export interface BookingExceptionView {
  readonly kind: BookingExceptionKind;
  /** One of BOOKING_EXCEPTION_LABELS: the words the case page uses for the same state. */
  readonly label: string;
  /** The latest failed attempt of the kind (book for a failed booking, payout for a failed payout); null when no payout was started. */
  readonly cause: BookingExceptionCauseView | null;
}

/** One row of GET /api/v1/applications?view=booking-exceptions: the case summary and why it is listed. */
export interface BookingExceptionRow extends ApplicationSummary {
  readonly bookingException: BookingExceptionView;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

/** Said after every failure that retrying cannot fix. */
const ESCALATE = "Retrying will not help. Escalate this case; it can't be resolved in this release.";

/** "(CODE, account SIM-LA-000001)", "(CODE)", "(account SIM-LA-000001)" or "", from what the answer named. */
function parenthesised(parts: readonly (string | null)[]): string {
  const present = parts.filter((part): part is string => part !== null);
  return present.length === 0 ? '' : ` (${present.join(', ')})`;
}

/** " (interest, instalment 3, principal part)" for the differing fields, or "" when none are named. */
function fieldsDetail(fields: readonly string[]): string {
  return fields.length === 0 ? '' : ` (${mismatchFieldsText(fields)})`;
}

/** " Account SIM-LA-000001." when the answer named an account, or "". */
function accountSentence(accountNumber: string | null): string {
  return accountNumber === null ? '' : ` Account ${accountNumber}.`;
}

/** Wording for the refusals and notices of booking and payout, defined once. */
export const BOOKING_MESSAGES = {
  /** The field error for a missing or malformed `destinationAccount`. */
  destinationAccountInvalid: 'Enter a synthetic account number of 10 to 16 digits.',
  /** The detail of SELF_CHECK_NOT_ALLOWED. */
  selfCheck: 'You prepared this booking; a different user must check it.',
  /** The detail of RETRY_NOT_AVAILABLE: names the cause and says to escalate. */
  retryNotAvailable: (cause: RetryBlockingCause): string =>
    `The latest attempt ended with the cause "${cause}". Retrying will not help. Escalate this case.`,
  /** The 422 message for a `view` other than APPLICATION_LIST_VIEWS. */
  listViewInvalid: `The view must be one of: ${APPLICATION_LIST_VIEWS.join(', ')}.`,
  /** The loan account panel when the core could not be read. */
  loanAccountUnavailable: (cause: LoanAccountUnavailableCause, accountNumber: string): string =>
    cause === 'not_found'
      ? `Loan account details are unavailable: core banking (simulated) holds no record of account ${accountNumber}, which this case records as booked.`
      : `Loan account details are unavailable right now: core banking (simulated) is unavailable (${cause}). The account ${accountNumber} is booked.`,
  /** A BOOKING_FAILED case with no stored attempt (a defect; the page still says what it knows). */
  bookingFailedNoAttempt: 'Booking failed. No attempt is recorded for this case.',
  /** The booking got no answer. A timeout leaves the outcome unknown, so the retry is safe; an outage created nothing. */
  bookingUnavailable: (cause: ServiceUnavailableCause): string =>
    cause === 'timeout'
      ? 'Booking not confirmed by core banking (simulated): it did not answer in time. The outcome is unknown. Retrying with the same key is safe and cannot create a second account.'
      : 'Core banking (simulated) is unavailable (outage). No account was created. Retry the booking when it is back.',
  /** The core refused the booking: its code, and the account it named, if any. A dead end. */
  bookingRejected: (rejectionCode: string | null, accountNumber: string | null): string =>
    `Core banking (simulated) refused the booking${parenthesised([rejectionCode, accountNumber === null ? null : `account ${accountNumber}`])}. ${ESCALATE}`,
  /** The account the core created differs from the accepted offer: the differing fields and the account. A dead end. */
  bookingMismatch: (mismatchFields: readonly string[], accountNumber: string | null): string =>
    `The account core banking (simulated) created doesn't match the accepted offer${fieldsDetail(mismatchFields)}.${accountSentence(accountNumber)} ${ESCALATE}`,
  /** A BOOKED case whose payout was never started. The label is BOOKING_EXCEPTION_LABELS.payout_not_started. */
  payoutNotStarted: 'Retry the disbursement; the same key cannot pay twice.',
  /** The payout got no answer. A timeout leaves it unknown whether the money moved. */
  payoutUnavailable: (cause: ServiceUnavailableCause): string =>
    cause === 'timeout'
      ? 'Disbursement (simulated) did not answer in time (timeout). The payout may or may not have been made. Retry the disbursement; the same key cannot pay twice.'
      : 'Disbursement (simulated) is unavailable (outage). Retry the disbursement; the same key cannot pay twice.',
  /** The payout service refused the payout: its code. A dead end. */
  payoutRejected: (rejectionCode: string | null): string =>
    `Disbursement (simulated) refused the payout${rejectionCode === null ? '' : ` (${rejectionCode})`}. ${ESCALATE}`,
  /** The payout differs from the loan account: the differing fields and the account. A dead end. */
  payoutMismatch: (mismatchFields: readonly string[], accountNumber: string | null): string =>
    `The payout disbursement (simulated) made doesn't match the loan account${fieldsDetail(mismatchFields)}.${accountSentence(accountNumber)} ${ESCALATE}`,
  /** The problem shown when a retry ran and failed again. */
  retryDidNotSucceed: 'The retry did not succeed. The attempt is listed on this page.',
} as const;
