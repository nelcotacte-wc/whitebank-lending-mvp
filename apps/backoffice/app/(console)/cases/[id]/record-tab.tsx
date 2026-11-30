import {
  type ApplicationDetail,
  APPLICATION_STATUS_LABELS,
  DecisionRecordKind,
  EMPLOYMENT_TYPE_LABELS,
  formatPercent,
} from '@whitebank-lending-mvp/core/api';
import { Fact, FactList, formatCalendarDate, formatInstant, Money, TonePill } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PanelCard } from './panel-card';

const SECTION_HEADING_CLASS = 'font-display text-[19px] font-semibold';
const OUTLINE_LINK_CLASS =
  'inline-flex min-h-touch items-center justify-center self-start rounded-md border border-border bg-card px-4 font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/** The Decision record tab: the stored record, the replay check link and, when asked for, the replay result. */
export function RecordTab({ application, replay }: { readonly application: ApplicationDetail; readonly replay?: ReactNode }) {
  const { decision, currentDecision } = application;
  const { inputs, derived } = decision;
  return (
    <PanelCard id="record-heading" title="Decision record">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <TonePill tone="neutral">Immutable</TonePill>
        <p className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground">
          {currentDecision.kind === DecisionRecordKind.Recheck
            ? 'The record is stored once and never changed. This is the automated decision: it holds the inputs below, and its service results are listed under Earlier decision records on the Decision tab. The re-check is a record of its own, and the replay check re-runs the latest record.'
            : 'The record is stored once and never changed. It holds the inputs below and the service results on the Decision tab.'}
        </p>
      </div>
      <FactList>
        <Fact label="Amount">
          <Money amount={inputs.amount} /> over {inputs.tenorMonths} months
        </Fact>
        <Fact label="Declared monthly income">
          <Money amount={inputs.declaredMonthlyIncome} />
        </Fact>
        <Fact label="Verified monthly income">
          <Money amount={inputs.verifiedMonthlyIncome} />
        </Fact>
        <Fact label="Employment">{EMPLOYMENT_TYPE_LABELS[inputs.employmentType]}</Fact>
        <Fact label="Age at decision">{inputs.ageYears}</Fact>
        <Fact label="Decision date">{formatCalendarDate(inputs.decisionDate)}</Fact>
        <Fact label="Debt-to-income">
          {derived.debtToIncome === null ? 'Not available' : formatPercent(derived.debtToIncome)}
        </Fact>
        <Fact label="Income difference">{formatPercent(derived.incomeVariance)}</Fact>
        <Fact label="Outcome">{APPLICATION_STATUS_LABELS[decision.outcome]}</Fact>
        <Fact label="Recorded">
          <time dateTime={decision.recordedAt} className="font-mono">{formatInstant(decision.recordedAt)}</time>
        </Fact>
      </FactList>
      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <h3 className={SECTION_HEADING_CLASS}>Replay check</h3>
        <p className="text-sm text-muted-foreground">
          Recomputes the decision from the stored inputs and service results. No service is called.
        </p>
        <Link href="?tab=record&replay=1" className={OUTLINE_LINK_CLASS}>
          Run replay check
        </Link>
        {replay}
      </div>
    </PanelCard>
  );
}
