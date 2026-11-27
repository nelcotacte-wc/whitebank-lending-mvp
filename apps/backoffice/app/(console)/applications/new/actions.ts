'use server';

import {
  AMOUNT_PATTERN,
  CONSENT_TYPES,
  type ConsentType,
  HTTP_STATUS,
  INPUT_MESSAGES,
  ProblemCode,
  WHOLE_NUMBER_PATTERN,
} from '@whitebank-lending-mvp/core/api';
import {
  type ApplicationFormProblem,
  type ApplicationFormState,
  type ApplicationFormValues,
  applicationFormValuesFromFormData,
  fieldErrorsFromZod,
  isApplicationFormField,
  sessionEndReasonFor,
} from '@whitebank-lending-mvp/ui';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { ApiProblem, submitApplication } from '@/lib/api-client';

const RELOAD_DETAIL = 'This form was already used for a different application. Reload the page to start a new one.';
const MISSING_KEY_DETAIL = 'This form has expired. Reload the page and try again.';
const NEXT_STEP = 'Nothing was saved. Check the details and submit again.';

/** An amount typed as pesos: trimmed, required, and the exact decimal shape the API accepts. Product limits stay in the API. */
function decimalField(requiredMessage: string, invalidMessage: string) {
  return z.string().trim().min(1, requiredMessage).regex(AMOUNT_PATTERN, invalidMessage);
}

/**
 * The shape check the action repeats because Server Actions are public endpoints. It only decides whether
 * the input is the right kind of value (so no NaN or free text reaches the API); amount and tenor limits, and
 * which consents are needed, are the API's rules. A consent value that is not a known type was already dropped
 * when the form was read. Ids use the same loose UUID shape as the API.
 */
const submitApplicationSchema = z.object({
  idempotencyKey: z.guid(),
  applicantId: z.string().min(1, INPUT_MESSAGES.applicantRequired).pipe(z.guid(INPUT_MESSAGES.applicantUnknown)),
  amount: decimalField(INPUT_MESSAGES.amountRequired, INPUT_MESSAGES.amountInvalid),
  tenorMonths: z
    .string()
    .trim()
    .min(1, INPUT_MESSAGES.tenorRequired)
    .regex(WHOLE_NUMBER_PATTERN, INPUT_MESSAGES.tenorInvalid)
    .transform(Number)
    .refine(Number.isSafeInteger, INPUT_MESSAGES.tenorInvalid),
  declaredMonthlyIncome: decimalField(INPUT_MESSAGES.declaredIncomeRequired, INPUT_MESSAGES.incomeInvalid),
  verifiedMonthlyIncome: decimalField(INPUT_MESSAGES.verifiedIncomeRequired, INPUT_MESSAGES.incomeInvalid),
  consents: z.array(z.enum(CONSENT_TYPES as [ConsentType, ...ConsentType[]])),
});

function refused(values: ApplicationFormValues, problem: ApplicationFormProblem): ApplicationFormState {
  return { fieldErrors: [], problem, values };
}

function stateFor(error: ApiProblem, values: ApplicationFormValues): ApplicationFormState {
  if (error.status === HTTP_STATUS.UnprocessableEntity && error.fieldErrors.length > 0) {
    const shown = error.fieldErrors.filter(({ field }) => isApplicationFormField(field));
    // Fields the form does not show (the Idempotency-Key header, say) cannot sit next to a field.
    const hidden = error.fieldErrors.filter(({ field }) => !isApplicationFormField(field));
    return {
      fieldErrors: shown,
      problem: hidden.length > 0 ? { message: hidden.map(({ message }) => message).join(' ') } : null,
      values,
    };
  }
  if (error.code === ProblemCode.DuplicateOpenApplication) {
    return refused(values, { message: error.detail, openApplicationId: error.openApplicationId });
  }
  if (error.code === ProblemCode.IdempotencyKeyReused) {
    return refused(values, { message: RELOAD_DETAIL });
  }
  const followUp = error.requestId
    ? `${NEXT_STEP} If it keeps failing, give the request id to support.`
    : `${NEXT_STEP} If it keeps failing, contact support.`;
  const detail = error.requestId ? `${error.detail} (Request id: ${error.requestId})` : error.detail;
  return refused(values, { message: `${detail} ${followUp}` });
}

/**
 * Server Actions are public endpoints, so the input is checked again here for its shape and the API
 * decides every rule. A success always redirects to the new case (a 200 replay of the same key lands on the
 * same case); only a refusal is returned, with what was entered so the form keeps it.
 */
export async function submitApplicationAction(
  _previous: ApplicationFormState,
  formData: FormData,
): Promise<ApplicationFormState> {
  const values = applicationFormValuesFromFormData(formData);
  const parsed = submitApplicationSchema.safeParse({ ...values, idempotencyKey: formData.get('idempotencyKey') });
  if (!parsed.success) {
    // The key is a hidden field, so a person cannot fix it next to a field: they reload for a new one.
    if (parsed.error.issues.some(({ path }) => path[0] === 'idempotencyKey')) {
      return refused(values, { message: MISSING_KEY_DETAIL });
    }
    return { fieldErrors: fieldErrorsFromZod(parsed.error), problem: null, values };
  }
  const { idempotencyKey, ...request } = parsed.data;

  let caseId: string;
  try {
    caseId = (await submitApplication(request, idempotencyKey)).detail.id;
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      redirect(`/session/end?reason=${sessionEndReasonFor(error.code)}`);
    }
    return stateFor(error, values);
  }
  redirect(`/cases/${encodeURIComponent(caseId)}`);
}
