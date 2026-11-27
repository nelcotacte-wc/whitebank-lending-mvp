import {
  type ApplicationDetail,
  APPLICATION_STATUS_LABELS,
  CONSENT_CHANNEL_LABELS,
  CONSENT_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  formatPercent,
  NO_RECOMMENDED_AMOUNT_NOTE,
  NOT_SCORED_LABEL,
  type ServiceResultView,
} from '@whitebank-lending-mvp/core/api';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  formatInstant,
  HistoryTimeline,
  Money,
  OutcomeBanner,
  PrototypeLabel,
  ReasonList,
  RuleResultList,
  ScoreBreakdown,
  SimulatedBadge,
  StatusPill,
} from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { NO_VALUE } from '../../no-value';
import { LINK_CLASS } from '../../problem-view';

export interface CaseDetailViewProps {
  readonly application: ApplicationDetail;
  /** The replay section's content, present only when `?replay=1` was requested. */
  readonly replay?: ReactNode;
}

function Facts({ children }: { readonly children: ReactNode }) {
  return <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">{children}</dl>;
}

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words font-medium">{children}</dd>
    </div>
  );
}

function Section({ id, title, children }: { readonly id: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle id={id}>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <section aria-labelledby={id} className="flex flex-col gap-4">
          {children}
        </section>
      </CardContent>
    </Card>
  );
}

/** "fileDepth" is shown as "File depth". */
function humanize(key: string): string {
  const words = key.replace(/([A-Z])/g, ' $1').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function detailValue(value: string | number | boolean | null): string {
  if (value === null) {
    return NO_VALUE;
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  return String(value);
}

/** "Answered", or "Unavailable (simulated outage)" when the simulated service did not answer. */
function availabilityText(result: ServiceResultView): string {
  if (result.availability === 'available') {
    return 'Answered';
  }
  return result.cause ? `Unavailable (simulated ${result.cause})` : 'Unavailable';
}

function ServiceResult({ result }: { readonly result: ServiceResultView }) {
  const details = Object.entries(result.details);
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="min-w-0 break-words font-semibold">{result.serviceName}</h4>
        <SimulatedBadge />
      </div>
      <p className="break-words text-sm">
        {availabilityText(result)}
        {` · ${result.provider}`}
        {result.reference ? ` · Reference ${result.reference}` : ''}
      </p>
      {details.length > 0 ? (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {details.map(([key, value]) => (
            <div key={key} className="flex min-w-0 flex-wrap gap-x-2">
              <dt className="text-muted-foreground">{humanize(key)}</dt>
              <dd className="min-w-0 break-words">{detailValue(value)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <time dateTime={result.at} className="text-sm text-muted-foreground">
        {formatInstant(result.at)}
      </time>
    </li>
  );
}

function RecommendedTerms({ terms }: { readonly terms: ApplicationDetail['decision']['recommendedTerms'] }) {
  if (terms === null) {
    return <p className="text-sm text-muted-foreground">No recommended terms for this outcome.</p>;
  }
  if (terms.amount === null) {
    return <p className="break-words">{terms.note ?? NO_RECOMMENDED_AMOUNT_NOTE}</p>;
  }
  return (
    <p>
      <Money amount={terms.amount} /> over {terms.tenorMonths} months
      {terms.note ? <span className="block text-sm text-muted-foreground">{terms.note}</span> : null}
    </p>
  );
}

/** The whole case: header facts, outcome, request, consents, decision, decision record and history. */
export function CaseDetailView({ application, replay }: CaseDetailViewProps) {
  const { decision } = application;
  const { inputs, derived, versions } = decision;
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-col gap-3">
        <Link href="/cases" className={LINK_CLASS}>
          Back to cases
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="min-w-0 break-words text-2xl font-semibold">{application.reference}</h1>
          <StatusPill status={application.status} />
        </div>
        <PrototypeLabel />
        <Facts>
          <Fact label="Applicant">{application.applicant.displayName}</Fact>
          <Fact label="Customer reference">{application.applicant.customerReference}</Fact>
          <Fact label="Age">{application.applicant.ageYears}</Fact>
          <Fact label="Product">{application.productLabel}</Fact>
        </Facts>
      </header>

      <OutcomeBanner outcome={decision.outcome} score={decision.score} grade={decision.grade} />

      <Section id="request-heading" title="Request and income">
        <p className="text-lg font-semibold">
          <Money amount={application.amount} /> over {application.tenorMonths} months
        </p>
        <Facts>
          <Fact label="Declared monthly income">
            <Money amount={application.declaredMonthlyIncome} />
          </Fact>
          <Fact label="Verified monthly income">
            <Money amount={application.verifiedMonthlyIncome} />
          </Fact>
        </Facts>
      </Section>

      <Section id="consents-heading" title="Consents">
        <ul role="list" className="flex flex-col gap-2">
          {application.consents.map((consent) => (
            <li key={consent.type} className="flex flex-col gap-1 rounded-md border border-border p-3">
              <span className="break-words font-medium">{CONSENT_LABELS[consent.type]}</span>
              <span className="break-words text-sm">
                Text {consent.textVersion} · {CONSENT_CHANNEL_LABELS[consent.channel]}
              </span>
              <time dateTime={consent.givenAt} className="text-sm text-muted-foreground">
                {formatInstant(consent.givenAt)}
              </time>
              <span className="break-words text-sm">Recorded by {consent.recordedBy}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="decision-heading" title="Decision summary">
        <Facts>
          <Fact label="Score">{decision.score === null ? NOT_SCORED_LABEL : decision.score}</Fact>
          <Fact label="Grade">{decision.grade ?? NO_VALUE}</Fact>
        </Facts>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Reasons</h3>
          <ReasonList reasons={decision.reasons} />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Rule results</h3>
          <RuleResultList rules={decision.rules} />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Score breakdown</h3>
          <ScoreBreakdown breakdown={decision.scoreBreakdown} />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Recommended terms</h3>
          <RecommendedTerms terms={decision.recommendedTerms} />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Versions used</h3>
          <Facts>
            <Fact label="Product">{versions.product}</Fact>
            <Fact label="Rule set">{versions.ruleSet}</Fact>
            <Fact label="Scorecard">{versions.scorecard}</Fact>
            <Fact label="Engine">{versions.engine}</Fact>
          </Facts>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Service results</h3>
          {decision.services.length === 0 ? (
            <p className="text-sm text-muted-foreground">No service was called for this decision.</p>
          ) : (
            <ul role="list" className="flex flex-col gap-2">
              {decision.services.map((result) => (
                <ServiceResult key={result.service} result={result} />
              ))}
            </ul>
          )}
        </div>
      </Section>

      <Section id="record-heading" title="Decision record">
        <p className="text-sm text-muted-foreground">
          The record is stored once and never changed. It holds the inputs below and the service results above.
        </p>
        <Facts>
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
          <Fact label="Decision date">{inputs.decisionDate}</Fact>
          <Fact label="Debt-to-income">
            {derived.debtToIncome === null ? 'Not available' : formatPercent(derived.debtToIncome)}
          </Fact>
          <Fact label="Income difference">{formatPercent(derived.incomeVariance)}</Fact>
          <Fact label="Outcome">{APPLICATION_STATUS_LABELS[decision.outcome]}</Fact>
          <Fact label="Recorded">
            <time dateTime={decision.recordedAt}>{formatInstant(decision.recordedAt)}</time>
          </Fact>
        </Facts>
        <Link href="?replay=1" className={LINK_CLASS}>
          Run replay check
        </Link>
        {replay}
      </Section>

      <Section id="history-heading" title="History">
        <HistoryTimeline events={application.history} />
      </Section>
    </main>
  );
}
