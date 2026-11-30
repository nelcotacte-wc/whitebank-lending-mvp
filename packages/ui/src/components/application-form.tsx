'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ApplicationFormOptions,
  CONSENT_LABELS,
  CONSENT_TEXTS,
  CONSENT_TEXT_VERSIONS,
  CONSENT_TYPES,
  formatPesos,
} from '@whitebank-lending-mvp/core/api';
import { LoaderCircle } from 'lucide-react';
import { type ComponentProps, startTransition, useActionState, useEffect, useMemo, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { cn } from '../lib/cn';
import { Alert } from '../primitives/alert';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { Label } from '../primitives/label';
import { LINK_CLASS } from '../primitives/link-class';
import { FieldErrorStatus } from './field-error-status';
import { SelectList } from './select-list';
import {
  type ApplicationFormAction,
  type ApplicationFormField,
  type ApplicationFormState,
  type ApplicationFormSchema,
  buildApplicationFormSchema,
  EMPTY_APPLICATION_FORM_VALUES,
  isApplicationFormField,
} from './application-form-schema';

export interface ApplicationFormProps {
  /** Applicants and the product limits, from GET /api/v1/applications/form-options. */
  readonly options: ApplicationFormOptions;
  /** Generated on the server for this form, so a double click or a retry sends the same key. */
  readonly idempotencyKey: string;
  /** The Server Action. On success it redirects; only a refusal returns a state. */
  readonly action: ApplicationFormAction;
  readonly initialState: ApplicationFormState;
}

function Checkbox({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <input
      type="checkbox"
      className={cn(
        'mt-0.5 size-5 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
}

function FieldMessage({ id, children }: { readonly id: string; readonly children: string | undefined }) {
  // The "!" badge is drawn by CSS so the message text stays exactly the API's or the schema's words.
  return children ? (
    <p
      id={id}
      className="flex items-start gap-1.5 text-[13.5px] font-bold leading-snug text-destructive before:mt-px before:inline-flex before:size-4 before:shrink-0 before:items-center before:justify-center before:rounded-full before:bg-destructive before:text-[10px] before:font-extrabold before:text-destructive-foreground before:[content:'!'_/_'']"
    >
      {children}
    </p>
  ) : null;
}

const FIELD_LABEL_CLASS = 'text-sm font-bold';
const FIELD_HINT_CLASS = 'text-[13px] text-muted-foreground';

function describedBy(...ids: readonly (string | false | undefined)[]): string | undefined {
  const present = ids.filter((id): id is string => typeof id === 'string');
  return present.length > 0 ? present.join(' ') : undefined;
}

/** The loan officer's new-application form. It validates in the browser, then hands the FormData to the Server Action. */
export function ApplicationForm({ options, idempotencyKey, action, initialState }: ApplicationFormProps) {
  const schema = useMemo(() => buildApplicationFormSchema(options), [options]);
  const [state, formAction, isPending] = useActionState(action, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  // Set at once on a valid submit, before React has rendered `isPending`, so a fast second click is ignored.
  const sent = useRef(false);
  const wasPending = useRef(false);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<z.infer<ApplicationFormSchema>>({
    resolver: zodResolver(schema),
    defaultValues: { ...EMPTY_APPLICATION_FORM_VALUES, ...initialState.values, consents: [...(initialState.values?.consents ?? [])] },
  });

  const shownFieldErrors = useMemo(
    () => state.fieldErrors.filter(({ field }) => isApplicationFormField(field)),
    [state.fieldErrors],
  );

  // Show the Server Action's field errors next to their fields. The form's own validation replaces them on the next submit.
  useEffect(() => {
    shownFieldErrors.forEach(({ field, message }, index) => {
      if (isApplicationFormField(field)) {
        // Focus goes to the first invalid field, so a keyboard or screen reader user lands on what to fix.
        setError(field, { message }, { shouldFocus: index === 0 });
      }
    });
  }, [shownFieldErrors, setError]);

  // A disabled button drops focus; give it back when the attempt ends.
  useEffect(() => {
    if (!isPending) {
      sent.current = false;
    }
    if (wasPending.current && !isPending && document.activeElement === document.body) {
      submitRef.current?.focus();
    }
    wasPending.current = isPending;
  }, [isPending]);

  function submit(): void {
    const form = formRef.current;
    if (sent.current || !form) {
      return;
    }
    sent.current = true;
    const formData = new FormData(form);
    startTransition(() => {
      formAction(formData);
    });
  }

  const { product } = options;
  const message = (field: ApplicationFormField): string | undefined => {
    const error = errors[field];
    return error && typeof error.message === 'string' ? error.message : undefined;
  };

  return (
    <form
      ref={formRef}
      noValidate
      className="flex w-full min-w-0 max-w-[680px] flex-col gap-4 sm:flex-1 sm:basis-[520px] [&_[aria-invalid=true]]:border-2"
      aria-label="New application"
      aria-busy={isPending}
      onSubmit={(event) => void handleSubmit(submit)(event)}
    >
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      <FieldErrorStatus count={isPending ? 0 : Object.keys(errors).length} />

      {shownFieldErrors.length > 0 && !isPending ? (
        <Alert variant="destructive">
          Fix the {shownFieldErrors.length} highlighted {shownFieldErrors.length === 1 ? 'field' : 'fields'}.
        </Alert>
      ) : null}

      {state.problem ? (
        <Alert variant="destructive">
          <p>{state.problem.message}</p>
          {state.problem.openApplicationId ? (
            <p className="mt-2">
              <a className={LINK_CLASS} href={`/cases/${state.problem.openApplicationId}`}>
                Open the existing application
              </a>
            </p>
          ) : null}
        </Alert>
      ) : null}

      <p className="text-sm font-semibold text-muted-foreground">Product: {product.label}</p>

      <h2 className="font-display text-lg font-semibold">Applicant and loan</h2>
      <div className="flex flex-col gap-2">
        <Label htmlFor="applicantId" className={FIELD_LABEL_CLASS}>Applicant</Label>
        <Controller
          control={control}
          name="applicantId"
          render={({ field }) => (
            <SelectList
              ref={field.ref}
              id="applicantId"
              name={field.name}
              value={field.value}
              onValueChange={field.onChange}
              onBlur={field.onBlur}
              placeholder="Choose an applicant"
              required
              options={options.applicants.map((applicant) => ({
                value: applicant.id,
                label: `${applicant.displayName} (${applicant.customerReference})`,
              }))}
              aria-invalid={errors.applicantId ? true : undefined}
              aria-describedby={describedBy(!errors.applicantId && 'applicantId-hint', errors.applicantId && 'applicantId-error')}
            />
          )}
        />
        <FieldMessage id="applicantId-error">{message('applicantId')}</FieldMessage>
        {errors.applicantId ? null : (
          <p id="applicantId-hint" className={FIELD_HINT_CLASS}>
            Seeded synthetic applicants only.
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="amount" className={FIELD_LABEL_CLASS}>Loan amount (PHP)</Label>
          <Input
            id="amount"
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={errors.amount ? true : undefined}
            aria-describedby={describedBy('amount-hint', errors.amount && 'amount-error')}
            {...register('amount')}
          />
          <p id="amount-hint" className={FIELD_HINT_CLASS}>
            {formatPesos(product.minAmount)} to {formatPesos(product.maxAmount)}
          </p>
          <FieldMessage id="amount-error">{message('amount')}</FieldMessage>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="tenorMonths" className={FIELD_LABEL_CLASS}>Tenor (months)</Label>
          <Input
            id="tenorMonths"
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={errors.tenorMonths ? true : undefined}
            aria-describedby={describedBy('tenorMonths-hint', errors.tenorMonths && 'tenorMonths-error')}
            {...register('tenorMonths')}
          />
          <p id="tenorMonths-hint" className={FIELD_HINT_CLASS}>
            {product.minTenorMonths} to {product.maxTenorMonths} months
          </p>
          <FieldMessage id="tenorMonths-error">{message('tenorMonths')}</FieldMessage>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="declaredMonthlyIncome" className={FIELD_LABEL_CLASS}>Declared monthly income (PHP)</Label>
          <Input
            id="declaredMonthlyIncome"
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={errors.declaredMonthlyIncome ? true : undefined}
            aria-describedby={describedBy(errors.declaredMonthlyIncome && 'declaredMonthlyIncome-error')}
            {...register('declaredMonthlyIncome')}
          />
          <FieldMessage id="declaredMonthlyIncome-error">{message('declaredMonthlyIncome')}</FieldMessage>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="verifiedMonthlyIncome" className={FIELD_LABEL_CLASS}>Verified monthly income (PHP)</Label>
          <Input
            id="verifiedMonthlyIncome"
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={errors.verifiedMonthlyIncome ? true : undefined}
            aria-describedby={describedBy('verifiedMonthlyIncome-hint', errors.verifiedMonthlyIncome && 'verifiedMonthlyIncome-error')}
            {...register('verifiedMonthlyIncome')}
          />
          <p id="verifiedMonthlyIncome-hint" className={FIELD_HINT_CLASS}>
            Optional. Used to check the declared figure.
          </p>
          <FieldMessage id="verifiedMonthlyIncome-error">{message('verifiedMonthlyIncome')}</FieldMessage>
        </div>
      </div>

      <fieldset
        className={cn(
          'flex w-full min-w-0 flex-col gap-3 rounded-lg border bg-card p-5 shadow-card',
          errors.consents ? 'border-2 border-destructive' : 'border-border',
        )}
        aria-describedby={describedBy('consents-intro', errors.consents && 'consents-error')}
      >
        <legend className="float-left w-full p-0 font-display text-lg font-semibold">Consents</legend>
        <p id="consents-intro" className="text-sm text-muted-foreground">
          Record the applicant&apos;s consent on their behalf (branch-assisted). All three are required.
        </p>
        {CONSENT_TYPES.map((type) => (
          <div key={type} className="relative flex min-h-touch items-start gap-3">
            <Checkbox
              id={`consent-${type}`}
              value={type}
              aria-describedby={`consent-${type}-text consent-${type}-version`}
              {...register('consents')}
            />
            <div className="flex min-w-0 flex-col gap-1">
              <Label
                htmlFor={`consent-${type}`}
                className="leading-snug after:absolute after:inset-0 after:content-['']"
              >
                {CONSENT_LABELS[type]}
              </Label>
              <p id={`consent-${type}-text`} className="text-sm">
                {CONSENT_TEXTS[type]}
              </p>
              <p id={`consent-${type}-version`} className="text-sm text-muted-foreground">
                Consent text version {CONSENT_TEXT_VERSIONS[type]}
              </p>
            </div>
          </div>
        ))}
        <FieldMessage id="consents-error">{message('consents')}</FieldMessage>
      </fieldset>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button
          ref={submitRef}
          type="submit"
          variant="accent"
          disabled={isPending}
          className="min-h-12 px-[22px] text-[15px] font-extrabold"
        >
          {isPending ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : null}
          {isPending ? 'Running checks…' : 'Submit application'}
        </Button>
        <span className="min-w-0 flex-1 basis-60 text-sm leading-snug text-muted-foreground">
          Rules, score and simulated bureau and KYC/AML checks. Don&apos;t submit twice; the case opens when they finish.
        </span>
      </div>
      {isPending ? (
        <p role="status" className="sr-only">
          Running checks, this can take a few seconds.
        </p>
      ) : null}
    </form>
  );
}
