'use client';

import {
  type ApplicationDetail,
  type ApproverDecisionKind,
  type FieldError,
  isReviewReasonCode,
  NOT_APPROVABLE_TEXT,
  NOT_SCORED_LABEL,
  REVIEW_MESSAGES,
  REVIEW_REASON_CODES,
  REVIEW_REASON_TEXT,
} from '@whitebank-lending-mvp/core/api';
import { Alert, Button, ConfirmDialog, Label, LINK_CLASS, ReasonList, Select } from '@whitebank-lending-mvp/ui';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { approverDecisionAction } from './actions';
import { useReportingAction } from './case-notices';
import { currentFigures } from './current-decision';
import { PanelCard } from './panel-card';
import {
  Field,
  FieldMessage,
  describedBy,
  focusFirstError,
  messageFor,
  NoteField,
  ReviewProblemAlert,
  SimulatedServicesNote,
  useFocusHeadingWhilePending,
} from './review-fields';
import { type CaseActionKind, INITIAL_REVIEW_STATE } from './review-state';
import { RecommendationSummary } from './review-summaries';
import { authorityText, decidedTermsText } from './review-text';
import { declineErrors, returnErrors } from './review-validation';
import { SECTION_IDS } from './section-ids';

export interface ApproverPanelProps {
  readonly application: ApplicationDetail;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
  /**
   * The monthly rate of the terms, in percent, for example "1.6000" (the case's pricing). The confirmations
   * leave it out when the case has none.
   */
  readonly monthlyRatePercent: string | null;
}

const fieldId = (field: string): string => `approver-${field}`;
const APPROVE_UNAVAILABLE_ID = 'approver-approve-unavailable';
/** What happens next when the approver's authority does not cover the case. Console wording, the same for every authority refusal. */
const NEXT_APPROVER_TEXT =
  'Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer.';
const NOT_APPROVABLE_REASONS: readonly string[] = Object.values(NOT_APPROVABLE_TEXT);
const APPROVE_UNAVAILABLE_FALLBACK = 'Approval is not available for this case.';
const NO_TERMS_TO_APPROVE = 'There is no recommendation with an amount to approve.';
const NO_RATE_TEXT = 'Monthly rate not available on this case.';
const HEADING_ID = SECTION_IDS.approver;

/** The notice a success ends with. The one form sends approve, decline or return; a return redirects, so it has none. */
function approverKind(formData: FormData): CaseActionKind | null {
  const decision = formData.get('decision');
  return decision === 'approve' || decision === 'decline' ? decision : null;
}
/** An approval sends no reason or note, so say so rather than let one typed here seem to go with it. */
const KEPT_WITH_DECLINE_OR_RETURN_HINT = 'The reason and note are kept with a decline or a return, not with an approval.';

/**
 * The approver's view of a RECOMMENDED case: the recommendation and how it differs from the automated one, the
 * decision summary, the approver's own authority and whether it covers the case. Approve is unavailable, with
 * the reason, when it does not. Approve, Decline and Return each ask for confirmation first, and what was
 * entered stays on an error and on cancel.
 */
export function ApproverPanel({ application, idempotencyKey, monthlyRatePercent }: ApproverPanelProps) {
  // The current decision: the grade and terms the approver sees are the newest record's (design D9).
  const record = currentFigures(application);
  const recommendation = application.recommendations[0] ?? null;
  const authority = application.viewerAuthority;
  const [state, formAction, isPending] = useActionState(useReportingAction(approverDecisionAction, approverKind), INITIAL_REVIEW_STATE);
  const formRef = useRef<HTMLFormElement>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState<readonly FieldError[]>([]);
  const [confirming, setConfirming] = useState<ApproverDecisionKind | null>(null);
  // Which decision was sent, so its button can say what is happening while the send is pending.
  const [sending, setSending] = useState<ApproverDecisionKind | null>(null);

  const errors = checked.length > 0 ? checked : isPending ? [] : state.fieldErrors;
  const hasTerms = recommendation !== null && recommendation.amount !== null && recommendation.tenorMonths !== null;
  const withinAuthority = authority === null || authority.covers;
  const approveAvailable = withinAuthority && hasTerms;
  // Authority refusal only: `covers` is also false when nobody can approve (a recommended decline, a case with no
  // grade), and those reasons already say what to do. The console never works out authority itself.
  const showsNextApprover =
    authority !== null && !authority.covers && authority.reason !== null && !NOT_APPROVABLE_REASONS.includes(authority.reason);
  const unavailableReason = authority?.reason ?? (authority?.maxAmount === null ? REVIEW_MESSAGES.noAuthority : APPROVE_UNAVAILABLE_FALLBACK);

  // The API's field errors arrive after the send: put the focus on the first one.
  useEffect(() => {
    focusFirstError(state.fieldErrors, fieldId);
  }, [state.fieldErrors]);
  useFocusHeadingWhilePending(isPending, HEADING_ID);

  function review(kind: ApproverDecisionKind): void {
    const found = kind === 'decline' ? declineErrors(reasonCode, note) : kind === 'return' ? returnErrors(note) : [];
    setChecked(found);
    if (found.length > 0) {
      focusFirstError(found, fieldId);
      return;
    }
    setConfirming(kind);
  }

  function send(): void {
    const form = formRef.current;
    if (!form) {
      return;
    }
    // The decision is a hidden field set from `confirming`, which is still the chosen one at this point.
    const data = new FormData(form);
    setSending(confirming);
    setConfirming(null);
    startTransition(() => {
      formAction(data);
    });
  }

  /** The terms being decided, in the words of the confirmation; null when the recommendation has none (a decline). */
  function termsBeingDecided(): string | null {
    if (!recommendation || recommendation.amount === null || recommendation.tenorMonths === null) {
      return null;
    }
    return decidedTermsText({
      amount: recommendation.amount,
      tenorMonths: recommendation.tenorMonths,
      grade: record.grade,
      monthlyRatePercent,
    });
  }

  function dialogFor(kind: ApproverDecisionKind): { readonly title: string; readonly confirmLabel: string } {
    const terms = termsBeingDecided();
    switch (kind) {
      case 'approve':
        return { title: `Approve ${terms ?? 'this case'}?`, confirmLabel: 'Confirm approval' };
      case 'decline':
        return { title: terms ? `Decline ${terms}?` : 'Decline this case?', confirmLabel: 'Confirm decline' };
      case 'return':
        return { title: 'Return this case to the loan officer?', confirmLabel: 'Confirm return' };
    }
  }

  const dialog = dialogFor(confirming ?? 'approve');

  return (
    <PanelCard id={HEADING_ID} title="Your decision">
      {recommendation ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Recommendation</h3>
          <div className="rounded-md border border-border p-3">
            <RecommendationSummary recommendation={recommendation} automated={record.recommendedTerms} />
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">Decision summary</h3>
        <p className="break-words text-sm">
          Score {record.score === null ? NOT_SCORED_LABEL : record.score}, grade {record.grade ?? 'not available'}
        </p>
        <SimulatedServicesNote />
        <ReasonList reasons={record.reasons} />
        <a href="?tab=decision" className={LINK_CLASS}>
          Open the full decision summary
        </a>
      </div>

      {authority ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Your authority</h3>
          <p className="break-words">
            {authority.maxAmount === null
              ? REVIEW_MESSAGES.noAuthority
              : `Your authority: ${authorityText(authority.maxAmount, authority.grades)}`}
          </p>
          {authority.covers ? (
            <p className="break-words font-medium">This case is within your authority</p>
          ) : (
            <Alert id={APPROVE_UNAVAILABLE_ID} variant="info">
              Approve is unavailable. {unavailableReason}
            </Alert>
          )}
          {showsNextApprover ? (
            <p className="break-words">
              {NEXT_APPROVER_TEXT}
            </p>
          ) : null}
        </div>
      ) : null}

      {withinAuthority && !hasTerms ? (
        <Alert id={APPROVE_UNAVAILABLE_ID} variant="info">
          Approve is unavailable. {NO_TERMS_TO_APPROVE}
        </Alert>
      ) : null}

      {state.problem && !isPending ? <ReviewProblemAlert problem={state.problem} caseId={application.id} /> : null}

      <form
        ref={formRef}
        noValidate
        aria-label="Decision"
        aria-busy={isPending}
        className="flex w-full max-w-2xl flex-col gap-4"
        onSubmit={(event) => event.preventDefault()}
      >
        <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
        <input type="hidden" name="applicationId" value={application.id} />
        <input type="hidden" name="version" value={application.version} />
        <input type="hidden" name="decision" value={confirming ?? ''} />

        <fieldset className="flex w-full min-w-0 flex-col gap-4 rounded-md border border-border p-4">
          <legend className="px-1 text-sm font-medium">To decline or return</legend>
          <p className="break-words text-sm text-muted-foreground">{KEPT_WITH_DECLINE_OR_RETURN_HINT}</p>
          <Field>
            <Label htmlFor={fieldId('reasonCode')}>Reason (required to decline)</Label>
            <Select
              id={fieldId('reasonCode')}
              name="reasonCode"
              value={reasonCode}
              aria-invalid={messageFor(errors, 'reasonCode') ? true : undefined}
              aria-describedby={describedBy(messageFor(errors, 'reasonCode') && fieldId('reasonCode-error'))}
              onChange={(event) => setReasonCode(event.target.value)}
            >
              <option value="">Choose a reason</option>
              {REVIEW_REASON_CODES.map((code) => (
                <option key={code} value={code}>
                  {REVIEW_REASON_TEXT[code]}
                </option>
              ))}
            </Select>
            <FieldMessage id={fieldId('reasonCode-error')}>{messageFor(errors, 'reasonCode')}</FieldMessage>
          </Field>
          <NoteField
            id={fieldId('note')}
            label="Note (required to decline or return)"
            value={note}
            error={messageFor(errors, 'note')}
            onChange={setNote}
          />
        </fieldset>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            type="button"
            variant="accent"
            disabled={isPending || !approveAvailable}
            aria-describedby={approveAvailable ? undefined : APPROVE_UNAVAILABLE_ID}
            className="w-full sm:w-auto"
            onClick={() => review('approve')}
          >
            {isPending && sending === 'approve' ? 'Approving…' : 'Approve'}
          </Button>
          <Button type="button" variant="destructive" disabled={isPending} className="w-full sm:w-auto" onClick={() => review('decline')}>
            {isPending && sending === 'decline' ? 'Declining…' : 'Decline'}
          </Button>
          <Button type="button" variant="destructive" disabled={isPending} className="w-full sm:w-auto" onClick={() => review('return')}>
            {isPending && sending === 'return' ? 'Returning…' : 'Return to loan officer'}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirming !== null}
        title={dialog.title}
        confirmLabel={dialog.confirmLabel}
        confirmVariant={confirming === 'decline' || confirming === 'return' ? 'destructive' : 'primary'}
        onConfirm={send}
        onCancel={() => setConfirming(null)}
      >
        {confirming === 'decline' && isReviewReasonCode(reasonCode) ? <p>{REVIEW_REASON_TEXT[reasonCode]}</p> : null}
        {confirming === 'decline' || confirming === 'return' ? <p>Note: {note.trim()}</p> : null}
        {confirming === 'approve' && !monthlyRatePercent ? <p>{NO_RATE_TEXT}</p> : null}
        {confirming === 'approve' ? <p>The loan officer prepares the offer next.</p> : null}
        {confirming === 'decline' ? (
          <p>The case closes and the applicant is not offered a loan. Your reason and note are kept in the case history.</p>
        ) : null}
        {confirming === 'return' ? (
          <p>The loan officer gets the case back with your note and can send a new recommendation.</p>
        ) : null}
      </ConfirmDialog>
    </PanelCard>
  );
}
