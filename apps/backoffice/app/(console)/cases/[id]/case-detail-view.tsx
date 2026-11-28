import {
  type ApplicationDetail,
  ApplicationStatus,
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
  Fact,
  FactList,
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
import { ApproverPanel } from './approver-panel';
import { BookingCheckPanel } from './booking-check-panel';
import { BookingFailurePanel } from './booking-failure-panel';
import { BookingPanel } from './booking-panel';
import { showsDisbursementPanel } from './booking-text';
import { DisbursementPanel } from './disbursement-panel';
import { LoanAccountPanel } from './loan-account-panel';
import { OfferPanel } from './offer-panel';
import { showsOfferPanel } from './offer-text';
import { PanelCard } from './panel-card';
import { RecommendationPanel } from './recommendation-panel';
import { RecordsAgreePanel } from './records-agree-panel';
import { hasReviewHistory, ReviewHistory } from './review-summaries';

export interface CaseDetailViewProps {
  readonly application: ApplicationDetail;
  /** The replay section's content, present only when `?replay=1` was requested. */
  readonly replay?: ReactNode;
  /** The key a recommendation, decision, acceptance or booking step sent from this render carries. */
  readonly idempotencyKey: string;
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
        <FactList className="text-sm">
          {details.map(([key, value]) => (
            <Fact key={key} label={humanize(key)}>
              {detailValue(value)}
            </Fact>
          ))}
        </FactList>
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
export function CaseDetailView({ application, replay, idempotencyKey }: CaseDetailViewProps) {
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
        <FactList>
          <Fact label="Applicant">{application.applicant.displayName}</Fact>
          <Fact label="Customer reference">{application.applicant.customerReference}</Fact>
          <Fact label="Age">{application.applicant.ageYears}</Fact>
          <Fact label="Product">{application.productLabel}</Fact>
        </FactList>
      </header>

      <OutcomeBanner outcome={decision.outcome} score={decision.score} grade={decision.grade} />

      {application.actions.recommend ? (
        <RecommendationPanel application={application} idempotencyKey={idempotencyKey} />
      ) : null}
      {application.actions.decide ? (
        <ApproverPanel
          application={application}
          idempotencyKey={idempotencyKey}
          monthlyRatePercent={application.pricing?.monthlyAddOnRatePercent ?? null}
        />
      ) : null}
      {showsOfferPanel(application) ? <OfferPanel application={application} idempotencyKey={idempotencyKey} /> : null}

      {application.actions.submitBooking ? <BookingPanel application={application} idempotencyKey={idempotencyKey} /> : null}
      {application.status === ApplicationStatus.BookingPendingCheck && application.booking !== null ? (
        <BookingCheckPanel application={application} idempotencyKey={idempotencyKey} />
      ) : null}
      {application.status === ApplicationStatus.BookingFailed ? (
        <BookingFailurePanel application={application} idempotencyKey={idempotencyKey} />
      ) : null}
      {showsDisbursementPanel(application) ? (
        <DisbursementPanel application={application} idempotencyKey={idempotencyKey} />
      ) : null}
      {application.loanAccount !== null ? <LoanAccountPanel loanAccount={application.loanAccount} /> : null}
      {application.recordsAgree !== null ? <RecordsAgreePanel recordsAgree={application.recordsAgree} /> : null}

      {hasReviewHistory(application) ? (
        <PanelCard id="review-heading" title={application.actions.decide ? 'Earlier on this case' : 'Review'}>
          <ReviewHistory application={application} />
        </PanelCard>
      ) : null}

      <PanelCard id="request-heading" title="Request and income">
        <p className="text-lg font-semibold">
          <Money amount={application.amount} /> over {application.tenorMonths} months
        </p>
        <FactList>
          <Fact label="Declared monthly income">
            <Money amount={application.declaredMonthlyIncome} />
          </Fact>
          <Fact label="Verified monthly income">
            <Money amount={application.verifiedMonthlyIncome} />
          </Fact>
        </FactList>
      </PanelCard>

      <PanelCard id="consents-heading" title="Consents">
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
      </PanelCard>

      <PanelCard id="decision-heading" title="Decision summary">
        <FactList>
          <Fact label="Score">{decision.score === null ? NOT_SCORED_LABEL : decision.score}</Fact>
          <Fact label="Grade">{decision.grade ?? NO_VALUE}</Fact>
        </FactList>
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
          <FactList>
            <Fact label="Product">{versions.product}</Fact>
            <Fact label="Rule set">{versions.ruleSet}</Fact>
            <Fact label="Scorecard">{versions.scorecard}</Fact>
            <Fact label="Engine">{versions.engine}</Fact>
          </FactList>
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
      </PanelCard>

      <PanelCard id="record-heading" title="Decision record">
        <p className="text-sm text-muted-foreground">
          The record is stored once and never changed. It holds the inputs below and the service results above.
        </p>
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
          <Fact label="Decision date">{inputs.decisionDate}</Fact>
          <Fact label="Debt-to-income">
            {derived.debtToIncome === null ? 'Not available' : formatPercent(derived.debtToIncome)}
          </Fact>
          <Fact label="Income difference">{formatPercent(derived.incomeVariance)}</Fact>
          <Fact label="Outcome">{APPLICATION_STATUS_LABELS[decision.outcome]}</Fact>
          <Fact label="Recorded">
            <time dateTime={decision.recordedAt}>{formatInstant(decision.recordedAt)}</time>
          </Fact>
        </FactList>
        <Link href="?replay=1" className={LINK_CLASS}>
          Run replay check
        </Link>
        {replay}
      </PanelCard>

      <PanelCard id="history-heading" title="History">
        <HistoryTimeline events={application.history} />
      </PanelCard>
    </main>
  );
}
