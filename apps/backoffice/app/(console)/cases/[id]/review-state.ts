import type { FieldError } from '@whitebank-lending-mvp/core/api';

// What a case action's panel holds: the refusal the Server Action returned, or `done` once the panel has
// seen the action succeed. A success revalidates the case page, so the panel is usually replaced by the
// new case; `done` is what the panel hands to the page's status notice before that happens.

/** The case actions that end with a status notice. A return redirects to the case list instead. */
export type CaseActionKind =
  | 'recommend'
  | 'recheck'
  | 'approve'
  | 'decline'
  | 'prepare-offer'
  | 'accept-offer'
  | 'submit-booking'
  | 'check-booking'
  | 'retry-booking'
  | 'retry-disbursement';

/** A message for the whole panel. `reload` is set when the case page the person sees is out of date. */
export interface ReviewProblem {
  readonly message: string;
  readonly reload: boolean;
  /** The API's request id, shown on its own line when the message is the API's own words. */
  readonly requestId?: string;
}

/** What a Server Action returns when the action did not succeed, and what a panel holds before it has sent anything. */
export interface ReviewRefusalState {
  /** Errors the API (or the shape check) tied to a field of the form. */
  readonly fieldErrors: readonly FieldError[];
  readonly problem: ReviewProblem | null;
  readonly status?: undefined;
  readonly action?: undefined;
}

/** The action succeeded. Console state only: no API or Server Action returns it. */
export interface ReviewDoneState {
  readonly fieldErrors: readonly [];
  readonly problem: null;
  readonly status: 'done';
  readonly action: CaseActionKind;
}

export type ReviewActionState = ReviewRefusalState | ReviewDoneState;

export const INITIAL_REVIEW_STATE: ReviewActionState = { fieldErrors: [], problem: null };

/** The fields the recommendation form shows; an error for any other field goes to the panel message. */
export const RECOMMENDATION_FIELDS = ['decision', 'amount', 'tenorMonths', 'reasonCode', 'note'] as const;
/** The re-check form shows no field: the service and the version are sent from the page, so any field error goes to the panel message. */
export const RECHECK_FIELDS = [] as const;
/** The fields the approver's decline and return forms show. */
export const APPROVER_FIELDS = ['reasonCode', 'note'] as const;

export function fieldMessage(state: ReviewActionState, field: string): string | undefined {
  return state.fieldErrors.find((error) => error.field === field)?.message;
}

/** The field the booking form shows; the booking check and the two retries have no field. */
export const BOOKING_FIELDS = ['destinationAccount'] as const;

/** The field the acceptance form shows; an error for any other field goes to the panel message. */
export const ACCEPTANCE_FIELDS = ['borrowerAccepted'] as const;
