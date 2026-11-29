'use client';

import { Button, ConfirmDialog } from '@whitebank-lending-mvp/ui';
import { type ReactNode, startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { useReportingAction } from './case-notices';
import { ReviewProblemAlert, useFocusHeadingWhilePending } from './review-fields';
import { type CaseActionKind, INITIAL_REVIEW_STATE, type ReviewActionState } from './review-state';

export interface BookingStepContext {
  /** What the last send returned: field errors and the panel message. */
  readonly state: ReviewActionState;
  /** True from the confirmation until the response arrives. */
  readonly pending: boolean;
}

export interface BookingStepFormProps {
  readonly applicationId: string;
  /** The case version the page was rendered from; the API refuses it if the case has moved on. */
  readonly version: number;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
  /** The Server Action that sends the request. */
  readonly action: (previous: ReviewActionState, formData: FormData) => Promise<ReviewActionState>;
  /** Which notice a success ends with. */
  readonly actionKind: CaseActionKind;
  /** The accessible name of the form, for example "Submit booking". */
  readonly formLabel: string;
  /** The id of the panel heading, which takes focus while the send is pending. */
  readonly headingId: string;
  /** The action button's text, and its text while the send is pending. */
  readonly actionLabel: string;
  readonly pendingLabel: string;
  readonly dialogTitle: string;
  readonly confirmLabel: string;
  /** What the person is about to do, in full. */
  readonly dialogBody: ReactNode;
  /** Checked before the confirmation opens; return false to stop (the panel shows why). */
  readonly onReview?: () => boolean;
  /** Fields of the form, with the last send's state. */
  readonly children?: (context: BookingStepContext) => ReactNode;
}

/**
 * One consequential booking step: a form with the case id, the version and the key, one action button, and a
 * confirmation before anything is sent. The button is disabled while the request is pending and a second
 * confirm press is ignored, so a double-click sends one request.
 */
export function BookingStepForm({
  applicationId,
  version,
  idempotencyKey,
  action,
  actionKind,
  formLabel,
  headingId,
  actionLabel,
  pendingLabel,
  dialogTitle,
  confirmLabel,
  dialogBody,
  onReview,
  children,
}: BookingStepFormProps) {
  const [state, formAction, pending] = useActionState(useReportingAction(action, actionKind), INITIAL_REVIEW_STATE);
  const formRef = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);
  const [confirming, setConfirming] = useState(false);

  useFocusHeadingWhilePending(pending, headingId);
  // A response, success or not, frees the form for the next send.
  useEffect(() => {
    if (!pending) {
      inFlight.current = false;
    }
  }, [pending]);

  function review(): void {
    if (pending || (onReview !== undefined && !onReview())) {
      return;
    }
    setConfirming(true);
  }

  function send(): void {
    const form = formRef.current;
    setConfirming(false);
    if (!form || inFlight.current) {
      return;
    }
    inFlight.current = true;
    const data = new FormData(form);
    startTransition(() => {
      formAction(data);
    });
  }

  return (
    <>
      {state.problem && !pending ? <ReviewProblemAlert problem={state.problem} caseId={applicationId} /> : null}
      <form
        ref={formRef}
        noValidate
        aria-label={formLabel}
        aria-busy={pending}
        className="flex w-full max-w-2xl flex-col gap-4"
        onSubmit={(event) => event.preventDefault()}
      >
        <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
        <input type="hidden" name="applicationId" value={applicationId} />
        <input type="hidden" name="version" value={version} />
        {children?.({ state, pending })}
        <Button type="button" variant="accent" disabled={pending} className="w-full sm:w-auto" onClick={review}>
          {actionLabel}
        </Button>
        {/* The button keeps its name while it is disabled; this line says what is happening. */}
        {pending ? (
          <p role="status" className="text-sm text-muted-foreground">
            {pendingLabel}
          </p>
        ) : null}
      </form>
      <ConfirmDialog
        open={confirming}
        title={dialogTitle}
        confirmLabel={confirmLabel}
        pending={pending}
        pendingLabel={pendingLabel}
        onConfirm={send}
        onCancel={() => setConfirming(false)}
      >
        {dialogBody}
      </ConfirmDialog>
    </>
  );
}
