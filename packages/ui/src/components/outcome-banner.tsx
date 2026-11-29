import {
  APPLICATION_STATUS_LABELS,
  type DecisionGrade,
  type DecisionReasonView,
  type DecisionOutcome,
  NOT_SCORED_LABEL,
} from '@whitebank-lending-mvp/core/api';
import { CircleAlert, CircleCheck, CircleX, type LucideIcon } from 'lucide-react';
import { cn } from '../lib/cn';

export interface OutcomeBannerProps {
  readonly outcome: DecisionOutcome;
  /** Null when the decision was not scored. */
  readonly score: number | null;
  readonly grade: DecisionGrade | null;
  /** Listed for a referral or an auto-decline, with their codes. An approval shows none. */
  readonly reasons?: readonly DecisionReasonView[];
  readonly className?: string;
}

interface OutcomeStyle {
  readonly label: string;
  readonly summary: string;
  /** Whether the reasons are listed in the banner. */
  readonly listsReasons: boolean;
  readonly icon: LucideIcon;
  readonly className: string;
}

const OUTCOMES: Readonly<Record<DecisionOutcome, OutcomeStyle>> = {
  AUTO_APPROVED: {
    label: APPLICATION_STATUS_LABELS.AUTO_APPROVED,
    summary: 'The automated decision approved this application.',
    listsReasons: false,
    icon: CircleCheck,
    className: 'border-success bg-success-soft text-success-soft-foreground',
  },
  REFERRED: {
    label: APPLICATION_STATUS_LABELS.REFERRED,
    summary: 'The automated decision sent this application to a person for review.',
    listsReasons: true,
    icon: CircleAlert,
    className: 'border-warning bg-warning-soft text-warning-soft-foreground',
  },
  AUTO_DECLINED: {
    label: APPLICATION_STATUS_LABELS.AUTO_DECLINED,
    summary: 'The automated decision declined this application.',
    listsReasons: true,
    icon: CircleX,
    className: 'border-destructive bg-destructive-soft text-destructive-soft-foreground',
  },
};

/** "Not scored", or "Score 612, grade C" (the grade is left out when there is none). */
function scoreLine(score: number | null, grade: DecisionGrade | null): string {
  if (score === null) {
    return NOT_SCORED_LABEL;
  }
  return grade ? `Score ${score}, grade ${grade}` : `Score ${score}`;
}

/** The decision outcome at the top of the case page: outcome, score and grade (or "Not scored"), and the simulated-data note. */
export function OutcomeBanner({ outcome, score, grade, reasons = [], className }: OutcomeBannerProps) {
  const { label, summary, listsReasons, icon: Icon, className: tone } = OUTCOMES[outcome];
  return (
    <section aria-label="Decision outcome" className={cn('flex flex-col gap-2 rounded-md border-2 p-4', tone, className)}>
      {/* A label, not part of the heading, so the heading text stays the outcome alone. */}
      <p className="text-xs font-semibold uppercase tracking-wide">Automated decision</p>
      <h2 className="flex items-center gap-2 text-xl font-semibold leading-tight">
        <Icon aria-hidden="true" className="size-6 shrink-0" />
        {label}
      </h2>
      <p className="text-sm">{summary}</p>
      {listsReasons && reasons.length > 0 ? (
        <ul role="list" className="flex flex-col gap-2">
          {reasons.map((reason) => (
            <li key={reason.code} className="flex flex-col gap-1 rounded-md border border-current/30 bg-card p-3 text-card-foreground">
              <span className="break-words text-sm">{reason.text}</span>
              <code className="break-all text-sm text-muted-foreground">{reason.code}</code>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-sm font-medium">{scoreLine(score, grade)}</p>
      <p className="text-sm">Decided using simulated bureau and screening results.</p>
    </section>
  );
}
