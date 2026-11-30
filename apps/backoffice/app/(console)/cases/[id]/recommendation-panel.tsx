'use client';

import {
  type ApplicationDetail,
  type FieldError,
  isReviewReasonCode,
  REVIEW_MESSAGES,
  REVIEW_REASON_CODES,
  REVIEW_REASON_TEXT,
  RECOMMEND_DECISIONS,
  type RecommendDecision,
} from '@whitebank-lending-mvp/core/api';
import { Button, ConfirmDialog, GradeBadge, Input, Label, Select } from '@whitebank-lending-mvp/ui';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { recommendAction } from './actions';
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
import { ApproverDecisionSummary, RecommendationSummary } from './review-summaries';
import { INITIAL_REVIEW_STATE } from './review-state';
import { automatedTermsText, RECOMMEND_DECISION_LABELS, termsText } from './review-text';
import { recommendationErrors } from './review-validation';
import { SECTION_IDS } from './section-ids';

export interface RecommendationPanelProps {
  readonly application: ApplicationDetail;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
}

const FIELD_ID_PREFIX = 'recommendation-';
const fieldId = (field: string): string => `${FIELD_ID_PREFIX}${field}`;
const HEADING_ID = SECTION_IDS.recommendation;

/** A radio option with its explanation, large enough to tap. */
function ChoiceOption({
  value,
  checked,
  disabled,
  label,
  hint,
  onChoose,
}: {
  readonly value: RecommendDecision;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly label: string;
  readonly hint: string;
  readonly onChoose: (value: RecommendDecision) => void;
}) {
  const id = fieldId(`decision-${value}`);
  return (
    // One label around the radio, its name and its hint, so the whole row is the tap target. The radio is
    // named by the label text alone (aria-labelledby) and described by the hint.
    <label
      htmlFor={id}
      className="flex min-h-touch cursor-pointer items-start gap-3 rounded-md p-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
    >
      <input
        type="radio"
        id={id}
        name="decision"
        value={value}
        checked={checked}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        className="mt-0.5 size-6 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        onChange={() => onChoose(value)}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span id={`${id}-label`} className="text-sm font-medium leading-snug">
          {label}
        </span>
        <span id={`${id}-hint`} className="break-words text-sm text-muted-foreground">
          {hint}
        </span>
      </span>
    </label>
  );
}

/**
 * The loan officer's form on a REFERRED case: the automated recommendation next to approve, counter-offer or
 * decline. A counter-offer starts from the recommended terms. A counter-offer or a decline differs from the
 * automated recommendation, so it needs a reason and a note. Sending asks for confirmation first, and what was
 * entered stays on an error and on cancel.
 */
export function RecommendationPanel({ application, idempotencyKey }: RecommendationPanelProps) {
  // The current decision: after a re-check, the automated recommendation is the re-check's (design D9).
  const current = currentFigures(application);
  const automated = current.recommendedTerms;
  const automatedAmount = automated?.amount ?? null;
  const [state, formAction, isPending] = useActionState(useReportingAction(recommendAction, 'recommend'), INITIAL_REVIEW_STATE);
  const formRef = useRef<HTMLFormElement>(null);
  const [decision, setDecision] = useState<RecommendDecision | ''>('');
  const [amount, setAmount] = useState(automatedAmount ?? '');
  const [tenorMonths, setTenorMonths] = useState(automated ? String(automated.tenorMonths) : '');
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState<readonly FieldError[]>([]);
  const [confirming, setConfirming] = useState(false);

  const isOverride = decision === 'counter_offer' || decision === 'decline';
  const errors = checked.length > 0 ? checked : isPending ? [] : state.fieldErrors;
  const earlier = application.recommendations ?? [];
  const returned = (application.approverDecisions ?? []).filter((entry) => entry.decision === 'return');

  // The API's field errors arrive after the send: put the focus on the first one.
  useEffect(() => {
    focusFirstError(state.fieldErrors, fieldId);
  }, [state.fieldErrors]);
  useFocusHeadingWhilePending(isPending, HEADING_ID);

  function review(): void {
    const found = recommendationErrors({ decision, amount, tenorMonths, reasonCode, note });
    setChecked(found);
    if (found.length > 0) {
      focusFirstError(found, fieldId);
      return;
    }
    setConfirming(true);
  }

  function send(): void {
    const form = formRef.current;
    if (!form) {
      return;
    }
    const data = new FormData(form);
    setConfirming(false);
    startTransition(() => {
      formAction(data);
    });
  }

  /** What is being sent, in words. Built only while confirming: the terms were checked by then, and formatting a half-typed amount would throw. */
  function chosenText(): string {
    if (decision === 'approve' && automated !== null && automatedAmount !== null) {
      return `Approve ${termsText(automatedAmount, automated.tenorMonths)}`;
    }
    if (decision === 'counter_offer') {
      return `Counter-offer ${termsText(amount.trim(), Number(tenorMonths.trim()))}`;
    }
    return decision === 'approve' ? RECOMMEND_DECISION_LABELS.approve : RECOMMEND_DECISION_LABELS.decline;
  }

  return (
    <PanelCard id={HEADING_ID} title="Your recommendation">
      <div className="flex flex-col gap-1 rounded-md border border-border p-3">
        <h3 className="font-semibold">Automated recommendation</h3>
        <p className="break-words">
          {automatedAmount !== null ? automatedTermsText(automated) : (automated?.note ?? 'No recommended terms.')}
        </p>
        {current.grade ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <span aria-hidden="true">Grade</span>
            <GradeBadge grade={current.grade} />
          </p>
        ) : null}
        <SimulatedServicesNote />
      </div>

      {earlier.length > 0 || returned.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Earlier on this case</h3>
          <ul role="list" className="flex flex-col gap-2">
            {earlier.map((recommendation) => (
              <li key={recommendation.id} className="rounded-md border border-border p-3">
                <RecommendationSummary recommendation={recommendation} automated={automated} />
              </li>
            ))}
            {returned.map((entry) => (
              <li key={entry.id} className="rounded-md border border-border p-3">
                <ApproverDecisionSummary decision={entry} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {state.problem && !isPending ? <ReviewProblemAlert problem={state.problem} caseId={application.id} /> : null}

      <form
        ref={formRef}
        noValidate
        aria-label="Recommendation"
        aria-busy={isPending}
        className="flex w-full max-w-2xl flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          review();
        }}
      >
        <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
        <input type="hidden" name="applicationId" value={application.id} />
        <input type="hidden" name="version" value={application.version} />

        <fieldset
          id={fieldId('decision')}
          tabIndex={-1}
          className="flex w-full min-w-0 flex-col gap-2 rounded-md border border-border p-4"
          aria-describedby={describedBy(messageFor(errors, 'decision') && fieldId('decision-error'))}
        >
          <legend className="px-1 text-sm font-medium">Your recommendation</legend>
          {RECOMMEND_DECISIONS.map((value) => (
            <ChoiceOption
              key={value}
              value={value}
              checked={decision === value}
              disabled={value === 'approve' && automatedAmount === null}
              label={RECOMMEND_DECISION_LABELS[value]}
              hint={
                value === 'approve'
                  ? automatedAmount !== null
                    ? `The automated terms: ${automatedTermsText(automated)}.`
                    : REVIEW_MESSAGES.noRecommendedTerms
                  : value === 'counter_offer'
                    ? 'Recommend other terms, starting from the automated ones.'
                    : 'Recommend that the application is declined.'
              }
              onChoose={setDecision}
            />
          ))}
          <FieldMessage id={fieldId('decision-error')}>{messageFor(errors, 'decision')}</FieldMessage>
        </fieldset>

        {decision === 'counter_offer' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <Label htmlFor={fieldId('amount')}>Counter-offer amount (PHP)</Label>
              <Input
                id={fieldId('amount')}
                name="amount"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                aria-invalid={messageFor(errors, 'amount') ? true : undefined}
                aria-describedby={describedBy(messageFor(errors, 'amount') && fieldId('amount-error'))}
                onChange={(event) => setAmount(event.target.value)}
              />
              <FieldMessage id={fieldId('amount-error')}>{messageFor(errors, 'amount')}</FieldMessage>
            </Field>
            <Field>
              <Label htmlFor={fieldId('tenorMonths')}>Counter-offer tenor (months)</Label>
              <Input
                id={fieldId('tenorMonths')}
                name="tenorMonths"
                inputMode="numeric"
                autoComplete="off"
                value={tenorMonths}
                aria-invalid={messageFor(errors, 'tenorMonths') ? true : undefined}
                aria-describedby={describedBy(messageFor(errors, 'tenorMonths') && fieldId('tenorMonths-error'))}
                onChange={(event) => setTenorMonths(event.target.value)}
              />
              <FieldMessage id={fieldId('tenorMonths-error')}>{messageFor(errors, 'tenorMonths')}</FieldMessage>
            </Field>
          </div>
        ) : null}

        {isOverride ? (
          <>
            <p className="rounded-md border border-border bg-info-soft p-3 text-sm text-info-soft-foreground">
              {REVIEW_MESSAGES.overrideReasonRequired}
            </p>
            <Field>
              <Label htmlFor={fieldId('reasonCode')}>Reason (required)</Label>
              <Select
                id={fieldId('reasonCode')}
                name="reasonCode"
                required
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
          </>
        ) : null}

        {decision !== '' ? (
          <NoteField
            id={fieldId('note')}
            label={isOverride ? 'Note (required)' : 'Note (optional)'}
            value={note}
            error={messageFor(errors, 'note')}
            onChange={setNote}
          />
        ) : null}

        <Button type="submit" variant="accent" disabled={isPending} className="w-full sm:w-auto sm:self-start">
          {isPending ? 'Sending recommendation…' : 'Send recommendation'}
        </Button>
      </form>

      <ConfirmDialog
        open={confirming}
        title="Send this recommendation?"
        confirmLabel="Confirm recommendation"
        onConfirm={send}
        onCancel={() => setConfirming(false)}
      >
        {confirming ? (
          <>
            <p className="font-semibold">{chosenText()}</p>
            {isOverride ? <p>This differs from the automated recommendation ({automatedTermsText(automated)}).</p> : null}
            {isReviewReasonCode(reasonCode) && isOverride ? <p>{REVIEW_REASON_TEXT[reasonCode]}</p> : null}
            {note.trim() !== '' ? <p>Note: {note.trim()}</p> : null}
            <p>It goes to an approver. You can’t change it after sending.</p>
          </>
        ) : null}
      </ConfirmDialog>
    </PanelCard>
  );
}
