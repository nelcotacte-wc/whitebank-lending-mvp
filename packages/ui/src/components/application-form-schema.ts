import {
  AMOUNT_PATTERN,
  type ApplicationFormOptions,
  CONSENT_TYPES,
  type ConsentType,
  compareDecimal,
  type FieldError,
  INPUT_MESSAGES,
  MAX_MONTHLY_INCOME,
  WHOLE_NUMBER_PATTERN,
} from '@whitebank-lending-mvp/core/api';
import { z } from 'zod';

// The application form's values are the strings a person typed, so what they entered can be shown
// back unchanged. Amounts stay decimal strings and are compared exactly with core's decimal helper
// (ADR-001 R2, R3).


/** What the form holds and what the Server Action receives, before it converts anything. */
export interface ApplicationFormValues {
  readonly applicantId: string;
  readonly amount: string;
  readonly tenorMonths: string;
  readonly declaredMonthlyIncome: string;
  readonly verifiedMonthlyIncome: string;
  readonly consents: readonly ConsentType[];
}

export const EMPTY_APPLICATION_FORM_VALUES: ApplicationFormValues = {
  applicantId: '',
  amount: '',
  tenorMonths: '',
  declaredMonthlyIncome: '',
  verifiedMonthlyIncome: '',
  consents: [],
};

/** A form-level problem: the API's message, and the open case when the problem is a duplicate. */
export interface ApplicationFormProblem {
  readonly message: string;
  /** Only for DUPLICATE_OPEN_APPLICATION: the form links to /cases/<openApplicationId>. */
  readonly openApplicationId?: string | undefined;
}

/**
 * What the new-application Server Action returns when it does not redirect (success always
 * redirects). The form shows each field error next to its field, the problem above the fields,
 * and keeps `values` in the inputs.
 */
export interface ApplicationFormState {
  readonly fieldErrors: readonly FieldError[];
  readonly problem: ApplicationFormProblem | null;
  /** What was submitted, or null before the first submit. */
  readonly values: ApplicationFormValues | null;
}

export const INITIAL_APPLICATION_FORM_STATE: ApplicationFormState = {
  fieldErrors: [],
  problem: null,
  values: null,
};

/** The Server Action's shape for React's useActionState. */
export type ApplicationFormAction = (state: ApplicationFormState, formData: FormData) => Promise<ApplicationFormState>;

/** The field names the form submits, in addition to `idempotencyKey`. */
export const APPLICATION_FORM_FIELDS = [
  'applicantId',
  'amount',
  'tenorMonths',
  'declaredMonthlyIncome',
  'verifiedMonthlyIncome',
  'consents',
] as const;
export type ApplicationFormField = (typeof APPLICATION_FORM_FIELDS)[number];

export function isApplicationFormField(field: string): field is ApplicationFormField {
  return (APPLICATION_FORM_FIELDS as readonly string[]).includes(field);
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/** Reads the submitted form into values. Anything that is not a known consent is dropped. */
export function applicationFormValuesFromFormData(formData: FormData): ApplicationFormValues {
  const given = new Set(formData.getAll('consents').filter((value): value is string => typeof value === 'string'));
  return {
    applicantId: text(formData, 'applicantId'),
    amount: text(formData, 'amount'),
    tenorMonths: text(formData, 'tenorMonths'),
    declaredMonthlyIncome: text(formData, 'declaredMonthlyIncome'),
    verifiedMonthlyIncome: text(formData, 'verifiedMonthlyIncome'),
    consents: CONSENT_TYPES.filter((type) => given.has(type)),
  };
}

function incomeSchema(requiredMessage: string) {
  return z
    .string()
    .trim()
    .min(1, requiredMessage)
    .refine((value) => value === '' || AMOUNT_PATTERN.test(value), INPUT_MESSAGES.incomeInvalid)
    .refine((value) => !AMOUNT_PATTERN.test(value) || (compareDecimal(value, '0') > 0 && compareDecimal(value, MAX_MONTHLY_INCOME) <= 0), INPUT_MESSAGES.incomeInvalid);
}

/** Built from the API's form options, because the product limits come from the API and not from constants. */
export function buildApplicationFormSchema(options: ApplicationFormOptions) {
  const { minAmount, maxAmount, minTenorMonths, maxTenorMonths } = options.product;
  const applicantIds = new Set(options.applicants.map((applicant) => applicant.id));

  return z.object({
    applicantId: z
      .string()
      .min(1, INPUT_MESSAGES.applicantRequired)
      .refine((value) => value === '' || applicantIds.has(value), INPUT_MESSAGES.applicantUnknown),
    amount: z
      .string()
      .trim()
      .min(1, INPUT_MESSAGES.amountRequired)
      .refine((value) => value === '' || AMOUNT_PATTERN.test(value), INPUT_MESSAGES.amountInvalid)
      .refine(
        (value) =>
          !AMOUNT_PATTERN.test(value) || (compareDecimal(value, minAmount) >= 0 && compareDecimal(value, maxAmount) <= 0),
        INPUT_MESSAGES.amountOutOfRange(minAmount, maxAmount),
      ),
    tenorMonths: z
      .string()
      .trim()
      .min(1, INPUT_MESSAGES.tenorRequired)
      .refine((value) => value === '' || WHOLE_NUMBER_PATTERN.test(value), INPUT_MESSAGES.tenorInvalid)
      .refine(
        (value) => !WHOLE_NUMBER_PATTERN.test(value) || (Number(value) >= minTenorMonths && Number(value) <= maxTenorMonths),
        INPUT_MESSAGES.tenorOutOfRange(minTenorMonths, maxTenorMonths),
      ),
    declaredMonthlyIncome: incomeSchema(INPUT_MESSAGES.declaredIncomeRequired),
    verifiedMonthlyIncome: incomeSchema(INPUT_MESSAGES.verifiedIncomeRequired),
    consents: z
      .array(z.enum(CONSENT_TYPES as [ConsentType, ...ConsentType[]]))
      .refine((given) => CONSENT_TYPES.every((type) => given.includes(type)), INPUT_MESSAGES.consentsRequired),
  });
}

export type ApplicationFormSchema = ReturnType<typeof buildApplicationFormSchema>;
