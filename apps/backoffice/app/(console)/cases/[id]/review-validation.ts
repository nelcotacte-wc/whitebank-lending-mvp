import {
  AMOUNT_PATTERN,
  type FieldError,
  INPUT_MESSAGES,
  isReviewReasonCode,
  MAX_REVIEW_NOTE_LENGTH,
  type RecommendDecision,
  REVIEW_MESSAGES,
  WHOLE_NUMBER_PATTERN,
} from '@whitebank-lending-mvp/core/api';
import { OVERRIDE_FIELD_MESSAGES } from './review-text';

// The checks the panels make before they ask for confirmation, so a person fixes a missing field
// without a round trip. They only repeat the API's rules about what must be filled in; the API still
// decides, including the limits of the product, and its own field errors are shown the same way.

export interface RecommendationEntries {
  readonly decision: RecommendDecision | '';
  readonly amount: string;
  readonly tenorMonths: string;
  readonly reasonCode: string;
  readonly note: string;
}

function noteError(note: string, message: string): FieldError | null {
  const trimmed = note.trim();
  if (trimmed === '') {
    return { field: 'note', message };
  }
  return trimmed.length > MAX_REVIEW_NOTE_LENGTH ? { field: 'note', message: REVIEW_MESSAGES.noteTooLong } : null;
}

function reasonCodeError(reasonCode: string, message: string): FieldError | null {
  if (reasonCode === '') {
    return { field: 'reasonCode', message };
  }
  return isReviewReasonCode(reasonCode) ? null : { field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeUnknown };
}

function termsErrors(amount: string, tenorMonths: string): FieldError[] {
  const errors: FieldError[] = [];
  const typedAmount = amount.trim();
  const typedTenor = tenorMonths.trim();
  if (typedAmount === '') {
    errors.push({ field: 'amount', message: REVIEW_MESSAGES.counterOfferAmountRequired });
  } else if (!AMOUNT_PATTERN.test(typedAmount)) {
    errors.push({ field: 'amount', message: INPUT_MESSAGES.amountInvalid });
  }
  if (typedTenor === '') {
    errors.push({ field: 'tenorMonths', message: REVIEW_MESSAGES.counterOfferTenorRequired });
  } else if (!WHOLE_NUMBER_PATTERN.test(typedTenor) || !Number.isSafeInteger(Number(typedTenor))) {
    errors.push({ field: 'tenorMonths', message: INPUT_MESSAGES.tenorInvalid });
  }
  return errors;
}

/** What is missing from the recommendation form. A counter-offer needs terms; a counter-offer or a decline needs a reason and a note. */
export function recommendationErrors(entries: RecommendationEntries): readonly FieldError[] {
  if (entries.decision === '') {
    return [{ field: 'decision', message: REVIEW_MESSAGES.decisionRequired }];
  }
  if (entries.decision === 'approve') {
    // A note is optional on an approval, but it still has a limit.
    return entries.note.trim().length > MAX_REVIEW_NOTE_LENGTH ? [{ field: 'note', message: REVIEW_MESSAGES.noteTooLong }] : [];
  }
  const terms = entries.decision === 'counter_offer' ? termsErrors(entries.amount, entries.tenorMonths) : [];
  const reason = reasonCodeError(entries.reasonCode, OVERRIDE_FIELD_MESSAGES.reasonCode);
  const note = noteError(entries.note, OVERRIDE_FIELD_MESSAGES.note);
  return [...terms, ...(reason ? [reason] : []), ...(note ? [note] : [])];
}

/** What is missing from the approver's decline form: a reason code and a note. */
export function declineErrors(reasonCode: string, note: string): readonly FieldError[] {
  const reason = reasonCodeError(reasonCode, REVIEW_MESSAGES.reasonCodeRequired);
  const noted = noteError(note, REVIEW_MESSAGES.noteRequired);
  return [...(reason ? [reason] : []), ...(noted ? [noted] : [])];
}

/** What is missing from the approver's return form: a note. */
export function returnErrors(note: string): readonly FieldError[] {
  const noted = noteError(note, REVIEW_MESSAGES.noteRequired);
  return noted ? [noted] : [];
}
