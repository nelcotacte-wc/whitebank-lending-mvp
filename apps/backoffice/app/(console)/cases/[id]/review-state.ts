import type { FieldError } from '@whitebank-lending-mvp/core/api';

// What the recommendation and approver Server Actions return when they do not succeed. A success
// revalidates the case page, so the panel is replaced by the new case and no state is needed for it.

/** A message for the whole panel. `reload` is set when the case page the person sees is out of date. */
export interface ReviewProblem {
  readonly message: string;
  readonly reload: boolean;
  /** The API's request id, shown on its own line when the message is the API's own words. */
  readonly requestId?: string;
}

export interface ReviewActionState {
  /** Errors the API (or the shape check) tied to a field of the form. */
  readonly fieldErrors: readonly FieldError[];
  readonly problem: ReviewProblem | null;
}

export const INITIAL_REVIEW_STATE: ReviewActionState = { fieldErrors: [], problem: null };

/** The fields the recommendation form shows; an error for any other field goes to the panel message. */
export const RECOMMENDATION_FIELDS = ['decision', 'amount', 'tenorMonths', 'reasonCode', 'note'] as const;
/** The fields the approver's decline and return forms show. */
export const APPROVER_FIELDS = ['reasonCode', 'note'] as const;

export function fieldMessage(state: ReviewActionState, field: string): string | undefined {
  return state.fieldErrors.find((error) => error.field === field)?.message;
}

/** The field the booking form shows; the booking check and the two retries have no field. */
export const BOOKING_FIELDS = ['destinationAccount'] as const;

/** The field the acceptance form shows; an error for any other field goes to the panel message. */
export const ACCEPTANCE_FIELDS = ['borrowerAccepted'] as const;
