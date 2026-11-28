'use client';

import type { FieldError } from '@whitebank-lending-mvp/core/api';
import { Alert, Label, SimulatedNote, Textarea } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef } from 'react';
import { LINK_CLASS } from '../../problem-view';
import type { ReviewProblem } from './review-state';

/** The longest note the API takes. */
export const NOTE_MAX_LENGTH = 1000;

/**
 * The message under a field, tied to it by id so a screen reader reads it with the field. It is a live
 * alert, so a message that appears (a failed check, a refusal) is announced even before focus reaches it.
 */
export function FieldMessage({ id, children }: { readonly id: string; readonly children: string | undefined }) {
  return children ? (
    <p id={id} role="alert" className="break-words text-sm text-destructive">
      {children}
    </p>
  ) : null;
}

export function describedBy(...ids: readonly (string | false | undefined)[]): string | undefined {
  const present = ids.filter((id): id is string => typeof id === 'string');
  return present.length > 0 ? present.join(' ') : undefined;
}

export function messageFor(errors: readonly FieldError[], field: string): string | undefined {
  return errors.find((error) => error.field === field)?.message;
}

/** Moves focus to the first field with an error, so a keyboard or screen reader user lands on what to fix. */
export function focusFirstError(errors: readonly FieldError[], idFor: (field: string) => string): void {
  const first = errors[0];
  if (first) {
    document.getElementById(idFor(first.field))?.focus();
  }
}

/**
 * While a send is pending the buttons that opened the confirmation are disabled, and a disabled button cannot
 * keep focus. Park the focus on the panel heading so it does not fall back to the top of the page.
 */
export function useFocusHeadingWhilePending(isPending: boolean, headingId: string): void {
  useEffect(() => {
    if (isPending) {
      document.getElementById(headingId)?.focus();
    }
  }, [isPending, headingId]);
}

/** A refusal for the whole panel, which takes focus when it appears. When the page is out of date it offers to reload the case. */
export function ReviewProblemAlert({ problem, caseId }: { readonly problem: ReviewProblem; readonly caseId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <Alert ref={ref} tabIndex={-1} variant="destructive">
      <p>{problem.message}</p>
      {problem.requestId ? <p className="mt-1 text-sm">Request id: {problem.requestId}</p> : null}
      {problem.reload ? (
        <p className="mt-2">
          <Link href={`/cases/${encodeURIComponent(caseId)}`} className={LINK_CLASS}>
            Reload
          </Link>
        </p>
      ) : null}
    </Alert>
  );
}

/** A labelled field with its hint and error, the same stack the new-application form uses. */
export function Field({ children }: { readonly children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-2">{children}</div>;
}

/** Marks what the panel shows from simulated bureau and KYC/AML results, and where the results are. */
export function SimulatedServicesNote() {
  return (
    <SimulatedNote className="text-muted-foreground">Based on simulated services — see Service results below.</SimulatedNote>
  );
}

/** A note field with its length limit and a running count, so the limit is known before the API refuses. */
export function NoteField({
  id,
  label,
  value,
  error,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly error: string | undefined;
  readonly onChange: (value: string) => void;
}) {
  return (
    <Field>
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        name="note"
        rows={3}
        maxLength={NOTE_MAX_LENGTH}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(error && `${id}-error`)}
        onChange={(event) => onChange(event.target.value)}
      />
      <p className="text-right text-sm text-muted-foreground">
        {value.length}/{NOTE_MAX_LENGTH}
      </p>
      <FieldMessage id={`${id}-error`}>{error}</FieldMessage>
    </Field>
  );
}
