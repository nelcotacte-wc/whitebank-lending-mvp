'use server';

import {
  AMOUNT_PATTERN,
  ApplicationStatus,
  APPROVER_DECISION_KINDS,
  type ApproverDecisionKind,
  type ApproverDecisionRequest,
  BOOKING_MESSAGES,
  type BookingActionResult,
  type FieldError,
  HTTP_STATUS,
  INPUT_MESSAGES,
  isReviewReasonCode,
  ProblemCode,
  RECOMMEND_DECISIONS,
  type RecommendDecision,
  type RecommendRequest,
  type ReviewReasonCode,
  REVIEW_MESSAGES,
  WHOLE_NUMBER_PATTERN,
} from '@whitebank-lending-mvp/core/api';
import { sessionEndReasonFor } from '@whitebank-lending-mvp/ui';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import {
  acceptOffer,
  ApiProblem,
  checkBooking,
  decideApplication,
  prepareOffer,
  recommendApplication,
  retryBooking,
  retryDisbursement,
  submitBooking,
} from '@/lib/api-client';
import { DESTINATION_ACCOUNT_PATTERN } from './booking-text';
import {
  ACCEPTANCE_FIELDS,
  APPROVER_FIELDS,
  BOOKING_FIELDS,
  INITIAL_REVIEW_STATE,
  RECOMMENDATION_FIELDS,
  type ReviewActionState,
} from './review-state';

const EXPIRED_DETAIL = 'This form has expired. Reload the case and try again.';
const KEY_REUSED_DETAIL = 'This form was already used for a different request. Reload the case and try again.';
const NOTHING_SAVED = 'Nothing was saved.';

/** The fields every review action carries, besides the decision: which case, which version of it, and the key. */
const requestIdentitySchema = z.object({
  applicationId: z.guid(),
  idempotencyKey: z.guid(),
  version: z
    .string()
    .regex(WHOLE_NUMBER_PATTERN)
    .transform(Number)
    .refine(Number.isSafeInteger),
});

function identityFrom(formData: FormData) {
  return requestIdentitySchema.safeParse({
    applicationId: formData.get('applicationId'),
    idempotencyKey: formData.get('idempotencyKey'),
    version: formData.get('version'),
  });
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

function refused(problem: ReviewActionState['problem']): ReviewActionState {
  return { fieldErrors: [], problem };
}

/** A reason code left empty is "not given"; one that is not on the list is refused here so no free text reaches the API. */
function reasonCodeFrom(formData: FormData): { readonly code: ReviewReasonCode | undefined; readonly error: FieldError | null } {
  const raw = text(formData, 'reasonCode');
  if (raw === '') {
    return { code: undefined, error: null };
  }
  return isReviewReasonCode(raw)
    ? { code: raw, error: null }
    : { code: undefined, error: { field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeUnknown } };
}

/** The note, only when something was written: whether a note is required is the API's rule. */
function noteFrom(formData: FormData): string | undefined {
  const note = text(formData, 'note');
  return note === '' ? undefined : note;
}

type Built<Request> =
  | { readonly request: Request; readonly fieldErrors?: undefined }
  | { readonly request?: undefined; readonly fieldErrors: readonly FieldError[] };

interface CounterOfferTerms {
  readonly amount: string;
  readonly tenorMonths: number;
}

/** Only the shape of the terms is checked (no NaN or free text reaches the API); the limits are the API's rules. */
function counterOfferTermsFrom(formData: FormData): Built<CounterOfferTerms> {
  const amount = text(formData, 'amount');
  const tenor = text(formData, 'tenorMonths');
  const tenorMonths = WHOLE_NUMBER_PATTERN.test(tenor) ? Number(tenor) : Number.NaN;
  const errors: FieldError[] = [];
  if (amount === '') {
    errors.push({ field: 'amount', message: REVIEW_MESSAGES.counterOfferAmountRequired });
  } else if (!AMOUNT_PATTERN.test(amount)) {
    errors.push({ field: 'amount', message: INPUT_MESSAGES.amountInvalid });
  }
  if (tenor === '') {
    errors.push({ field: 'tenorMonths', message: REVIEW_MESSAGES.counterOfferTenorRequired });
  } else if (!Number.isSafeInteger(tenorMonths)) {
    errors.push({ field: 'tenorMonths', message: INPUT_MESSAGES.tenorInvalid });
  }
  return errors.length > 0 ? { fieldErrors: errors } : { request: { amount, tenorMonths } };
}

/**
 * The request for each choice. Terms go only with a counter-offer, and an approval of the recommended
 * terms carries none (the API copies them). Which reasons and notes are required is the API's rule.
 */
function recommendRequestFrom(formData: FormData, version: number): Built<RecommendRequest> {
  const decision = z.enum(RECOMMEND_DECISIONS as [RecommendDecision, ...RecommendDecision[]]).safeParse(text(formData, 'decision'));
  if (!decision.success) {
    return { fieldErrors: [{ field: 'decision', message: REVIEW_MESSAGES.decisionInvalid }] };
  }
  const note = noteFrom(formData);
  if (decision.data === 'approve') {
    return { request: { version, decision: 'approve', ...(note !== undefined ? { note } : {}) } };
  }
  const reason = reasonCodeFrom(formData);
  const terms = decision.data === 'counter_offer' ? counterOfferTermsFrom(formData) : null;
  const errors = [...(reason.error ? [reason.error] : []), ...(terms?.fieldErrors ?? [])];
  if (errors.length > 0) {
    return { fieldErrors: errors };
  }
  return {
    request: {
      version,
      decision: decision.data,
      ...(terms?.request ?? {}),
      ...(reason.code !== undefined ? { reasonCode: reason.code } : {}),
      ...(note !== undefined ? { note } : {}),
    },
  };
}

/** An approval carries nothing but the version; a decline a reason code and a note; a return a note. */
function approverRequestFrom(formData: FormData, version: number): Built<ApproverDecisionRequest> {
  const decision = z
    .enum(APPROVER_DECISION_KINDS as [ApproverDecisionKind, ...ApproverDecisionKind[]])
    .safeParse(text(formData, 'decision'));
  if (!decision.success) {
    return { fieldErrors: [{ field: 'decision', message: REVIEW_MESSAGES.decisionInvalid }] };
  }
  if (decision.data === 'approve') {
    return { request: { version, decision: 'approve' } };
  }
  const note = noteFrom(formData);
  if (decision.data === 'return') {
    return { request: { version, decision: 'return', ...(note !== undefined ? { note } : {}) } };
  }
  const reason = reasonCodeFrom(formData);
  if (reason.error) {
    return { fieldErrors: [reason.error] };
  }
  return {
    request: {
      version,
      decision: 'decline',
      ...(reason.code !== undefined ? { reasonCode: reason.code } : {}),
      ...(note !== undefined ? { note } : {}),
    },
  };
}

/** What the API said, as the panel shows it: field errors next to their fields, everything else as a message. */
function stateFor(error: ApiProblem, shownFields: readonly string[]): ReviewActionState {
  if (error.status === HTTP_STATUS.UnprocessableEntity && error.fieldErrors.length > 0) {
    const shown = error.fieldErrors.filter(({ field }) => shownFields.includes(field));
    // The version and the key sit in hidden fields, so an error for them cannot be fixed next to a field.
    const hidden = error.fieldErrors.filter(({ field }) => !shownFields.includes(field));
    return {
      fieldErrors: shown,
      problem: hidden.length > 0 ? { message: hidden.map(({ message }) => message).join(' '), reload: true } : null,
    };
  }
  if (error.code === ProblemCode.ConcurrentUpdate) {
    return refused({ message: REVIEW_MESSAGES.caseChanged, reload: true });
  }
  if (error.code === ProblemCode.IdempotencyKeyReused) {
    return refused({ message: KEY_REUSED_DETAIL, reload: true });
  }
  if (error.code === ProblemCode.InvalidStatusTransition) {
    return refused({ message: error.detail, reload: true });
  }
  const detail = error.requestId ? `${error.detail} (Request id: ${error.requestId})` : error.detail;
  return refused({ message: `${detail} ${NOTHING_SAVED}`, reload: false });
}

/**
 * What the API said about an offer step. A 503 and an OFFER_NOT_AVAILABLE carry the API's own sentence, which
 * already says what was and was not done and what to do, so it is shown as it is (the case keeps its status).
 * Everything else reads as for the other review actions.
 */
function offerStateFor(error: ApiProblem, shownFields: readonly string[]): ReviewActionState {
  if (error.code === ProblemCode.DependencyUnavailable) {
    return refused({ message: error.detail, reload: false, ...(error.requestId ? { requestId: error.requestId } : {}) });
  }
  if (error.code === ProblemCode.OfferNotAvailable) {
    return refused({ message: error.detail, reload: true });
  }
  return stateFor(error, shownFields);
}

function endSession(error: ApiProblem): never {
  redirect(`/session/end?reason=${sessionEndReasonFor(error.code)}`);
}

/**
 * A loan officer's recommendation on a REFERRED case. Server Actions are public endpoints, so the shape of
 * the input is checked again here and the API decides every rule. A success revalidates the case page (the
 * panel goes away because the case is RECOMMENDED); a refusal is returned for the panel to show.
 */
export async function recommendAction(_previous: ReviewActionState, formData: FormData): Promise<ReviewActionState> {
  const identity = identityFrom(formData);
  if (!identity.success) {
    return refused({ message: EXPIRED_DETAIL, reload: true });
  }
  const { applicationId, idempotencyKey, version } = identity.data;
  const built = recommendRequestFrom(formData, version);
  if (built.request === undefined) {
    return { fieldErrors: built.fieldErrors, problem: null };
  }

  try {
    await recommendApplication(applicationId, built.request, idempotencyKey);
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      endSession(error);
    }
    return stateFor(error, RECOMMENDATION_FIELDS);
  }
  revalidatePath(`/cases/${applicationId}`);
  return INITIAL_REVIEW_STATE;
}

/**
 * An approver's approve, decline or return on a RECOMMENDED case. The approver sends no terms. An approve or
 * decline revalidates the case page; a successful return redirects to the case list instead, because the
 * returned case is no longer in the approver's view.
 */
export async function approverDecisionAction(_previous: ReviewActionState, formData: FormData): Promise<ReviewActionState> {
  const identity = identityFrom(formData);
  if (!identity.success) {
    return refused({ message: EXPIRED_DETAIL, reload: true });
  }
  const { applicationId, idempotencyKey, version } = identity.data;
  const built = approverRequestFrom(formData, version);
  if (built.request === undefined) {
    return { fieldErrors: built.fieldErrors, problem: null };
  }

  try {
    await decideApplication(applicationId, built.request, idempotencyKey);
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      endSession(error);
    }
    return stateFor(error, APPROVER_FIELDS);
  }
  if (built.request.decision === 'return') {
    // A return makes the case REFERRED, outside the approver's view, so the case page would only say "not allowed".
    redirect('/cases');
  }
  revalidatePath(`/cases/${applicationId}`);
  return INITIAL_REVIEW_STATE;
}

/**
 * A loan officer's "Prepare offer" on an AUTO_APPROVED or APPROVED case. The API asks the simulated core banking
 * service for the quote and stores it; preparing twice returns the stored offer. A success revalidates the case
 * page, which then shows the offer.
 */
export async function prepareOfferAction(_previous: ReviewActionState, formData: FormData): Promise<ReviewActionState> {
  const applicationId = z.guid().safeParse(formData.get('applicationId'));
  if (!applicationId.success) {
    return refused({ message: EXPIRED_DETAIL, reload: true });
  }

  try {
    await prepareOffer(applicationId.data);
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      endSession(error);
    }
    return offerStateFor(error, []);
  }
  revalidatePath(`/cases/${applicationId.data}`);
  return INITIAL_REVIEW_STATE;
}

/**
 * A loan officer's "Record acceptance and e-signature". It is sent only with the borrower-accepted statement
 * (checked again here so nothing reaches the API without it); the API decides every other rule. A success
 * revalidates the case page, which then shows the acceptance.
 */
export async function acceptOfferAction(_previous: ReviewActionState, formData: FormData): Promise<ReviewActionState> {
  const identity = identityFrom(formData);
  if (!identity.success) {
    return refused({ message: EXPIRED_DETAIL, reload: true });
  }
  const { applicationId, idempotencyKey, version } = identity.data;
  if (text(formData, 'borrowerAccepted') !== 'true') {
    return { fieldErrors: [{ field: 'borrowerAccepted', message: REVIEW_MESSAGES.borrowerAcceptedRequired }], problem: null };
  }

  try {
    await acceptOffer(applicationId, { version, borrowerAccepted: true }, idempotencyKey);
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      endSession(error);
    }
    return offerStateFor(error, ACCEPTANCE_FIELDS);
  }
  revalidatePath(`/cases/${applicationId}`);
  return INITIAL_REVIEW_STATE;
}

const SELF_CHECK_DETAIL = `You can't check your own booking. ${BOOKING_MESSAGES.selfCheck}`;

/**
 * What the API said about a booking step. A refused check by the maker, a retry that cannot help and a 503 carry
 * sentences that already say what was and was not done, so they are shown as they are; a stale page, a reused
 * key and a field error read as for the other review actions.
 */
function bookingStateFor(error: ApiProblem, shownFields: readonly string[]): ReviewActionState {
  if (error.code === ProblemCode.SelfCheckNotAllowed) {
    return refused({ message: SELF_CHECK_DETAIL, reload: false });
  }
  if (error.code === ProblemCode.RetryNotAvailable) {
    return refused({ message: error.detail, reload: true });
  }
  return offerStateFor(error, shownFields);
}

/** A booking step that answered 200: a retry that left the case where it was says so, since the page shows no new status. */
function afterBookingStep(result: BookingActionResult, applicationId: string, unchangedStatus: ApplicationStatus): ReviewActionState {
  revalidatePath(`/cases/${applicationId}`);
  if (result.payout !== undefined) {
    return refused({ message: BOOKING_MESSAGES.payoutCompletedByAnother, reload: true });
  }
  return result.status === unchangedStatus ? refused({ message: BOOKING_MESSAGES.retryDidNotSucceed, reload: false }) : INITIAL_REVIEW_STATE;
}

/**
 * Loan operations' "Submit booking for check". The destination is checked for shape here too, so nothing malformed
 * reaches the API; whether it is acceptable is the API's rule. A success revalidates the case page (BOOKING_PENDING_CHECK).
 */
export async function submitBookingAction(_previous: ReviewActionState, formData: FormData): Promise<ReviewActionState> {
  const identity = identityFrom(formData);
  if (!identity.success) {
    return refused({ message: EXPIRED_DETAIL, reload: true });
  }
  const { applicationId, idempotencyKey, version } = identity.data;
  const destinationAccount = text(formData, 'destinationAccount');
  if (!DESTINATION_ACCOUNT_PATTERN.test(destinationAccount)) {
    return { fieldErrors: [{ field: 'destinationAccount', message: BOOKING_MESSAGES.destinationAccountInvalid }], problem: null };
  }

  try {
    await submitBooking(applicationId, { version, destinationAccount }, idempotencyKey);
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      endSession(error);
    }
    return bookingStateFor(error, BOOKING_FIELDS);
  }
  revalidatePath(`/cases/${applicationId}`);
  return INITIAL_REVIEW_STATE;
}

/** A different supervisor's check: the API books in the simulated core and pays out. Every outcome shows on the re-read case. */
export async function checkBookingAction(_previous: ReviewActionState, formData: FormData): Promise<ReviewActionState> {
  const identity = identityFrom(formData);
  if (!identity.success) {
    return refused({ message: EXPIRED_DETAIL, reload: true });
  }
  const { applicationId, idempotencyKey, version } = identity.data;

  try {
    await checkBooking(applicationId, { version }, idempotencyKey);
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      endSession(error);
    }
    return bookingStateFor(error, []);
  }
  revalidatePath(`/cases/${applicationId}`);
  return INITIAL_REVIEW_STATE;
}

/** Loan operations' "Retry booking" on a BOOKING_FAILED case. A retry that fails again keeps the case failed and adds an attempt. */
export async function retryBookingAction(_previous: ReviewActionState, formData: FormData): Promise<ReviewActionState> {
  const identity = identityFrom(formData);
  if (!identity.success) {
    return refused({ message: EXPIRED_DETAIL, reload: true });
  }
  const { applicationId, idempotencyKey, version } = identity.data;

  let result: BookingActionResult;
  try {
    result = await retryBooking(applicationId, { version }, idempotencyKey);
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      endSession(error);
    }
    return bookingStateFor(error, []);
  }
  return afterBookingStep(result, applicationId, ApplicationStatus.BookingFailed);
}

/** Loan operations' "Retry disbursement" on a BOOKED case. A retry that fails again keeps the case booked and adds an attempt. */
export async function retryDisbursementAction(_previous: ReviewActionState, formData: FormData): Promise<ReviewActionState> {
  const identity = identityFrom(formData);
  if (!identity.success) {
    return refused({ message: EXPIRED_DETAIL, reload: true });
  }
  const { applicationId, idempotencyKey, version } = identity.data;

  let result: BookingActionResult;
  try {
    result = await retryDisbursement(applicationId, { version }, idempotencyKey);
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      endSession(error);
    }
    return bookingStateFor(error, []);
  }
  return afterBookingStep(result, applicationId, ApplicationStatus.Booked);
}
