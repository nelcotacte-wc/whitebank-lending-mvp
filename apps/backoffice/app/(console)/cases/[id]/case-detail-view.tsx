import {
  type ApplicationDetail,
  APPLICATION_STATUS_LABELS,
  CONSENT_CHANNEL_LABELS,
  CONSENT_LABELS,
  DecisionRecordKind,
  EMPLOYMENT_TYPE_LABELS,
  formatPercent,
  NO_RECOMMENDED_AMOUNT_NOTE,
  type ServiceResultView,
} from '@whitebank-lending-mvp/core/api';
import {
  Fact,
  FactList,
  formatAge,
  formatCalendarDate,
  formatInstant,
  formatScore,
  GradeBadge,
  HistoryTimeline,
  LINK_CLASS,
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
import { ApproverPanel } from './approver-panel';
import { BookingCheckPanel } from './booking-check-panel';
import { BookingFailurePanel } from './booking-failure-panel';
import { BookingPanel } from './booking-panel';
import { CaseNotices } from './case-notices';
import { CaseSectionNav } from './case-section-nav';
import { DisbursementPanel } from './disbursement-panel';
import { LoanAccountPanel } from './loan-account-panel';
import { personDecisionLine } from './notice-text';
import { OfferPanel } from './offer-panel';
import { PanelCard } from './panel-card';
import { currentFigures } from './current-decision';
import { RecheckNoticeSourceProvider } from './recheck-notice-source';
import { RecheckPanel } from './recheck-panel';
import { EarlierDecisionRecords, RecheckResult } from './recheck-record-summary';
import { RecommendationPanel } from './recommendation-panel';
import { RecordsAgreePanel } from './records-agree-panel';
import { ReviewHistory } from './review-summaries';
import { SECTION_IDS } from './section-ids';
import { availabilityText, moneyDetailAmount, serviceDetailText } from './service-detail-text';
import { shownPanels } from './shown-panels';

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

/** A money detail reads as pesos with tabular figures; any other detail is shown as it arrived. */
function ServiceDetailValue({ detailKey, value }: { readonly detailKey: string; readonly value: string | number | boolean | null }) {
  const amount = moneyDetailAmount(detailKey, value);
  return amount === null ? <>{serviceDetailText(value)}</> : <Money amount={amount} />;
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
        {result.reference ? (
          <>
            {' · Reference '}
            <span className="font-mono">{result.reference}</span>
          </>
        ) : null}
      </p>
      {details.length > 0 ? (
        <FactList className="text-sm">
          {details.map(([key, value]) => (
            <Fact key={key} label={humanize(key)}>
              <ServiceDetailValue detailKey={key} value={value} />
            </Fact>
          ))}
        </FactList>
      ) : null}
      <time dateTime={result.at} className="font-mono text-sm text-muted-foreground">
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
  // The banner and the record's outcome stay on the automated decision; the figures read the current one (design D9).
  const { decision, currentDecision } = application;
  const { inputs, derived } = decision;
  const figures = currentFigures(application);
  const { versions } = figures;
  const personDecision = personDecisionLine(application);
  const panels = shownPanels(application);
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-col gap-3">
        <Link href="/cases" className={LINK_CLASS}>
          Back to cases
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="min-w-0 break-words font-display text-2xl font-semibold">{application.reference}</h1>
          <StatusPill status={application.status} />
        </div>
        <PrototypeLabel />
        <FactList>
          <Fact label="Applicant">{application.applicant.displayName}</Fact>
          <Fact label="Customer reference">
            <span className="font-mono">{application.applicant.customerReference}</span>
          </Fact>
          <Fact label="Age">{formatAge(application.applicant.ageYears)}</Fact>
          <Fact label="Product">{application.productLabel}</Fact>
          {personDecision !== null ? <Fact label="Decision by a person">{personDecision}</Fact> : null}
        </FactList>
      </header>

      <CaseSectionNav application={application} />

      <OutcomeBanner outcome={decision.outcome} score={decision.score} grade={decision.grade} reasons={decision.reasons} />

      {/* The re-check moves no status, so its notice reads the current decision; that travels beside `detail`, not in it. */}
      <RecheckNoticeSourceProvider
        source={{
          id: currentDecision.id,
          kind: currentDecision.kind,
          recheckedService: currentDecision.recheckedService,
          outcome: currentDecision.outcome,
          score: currentDecision.score,
          grade: currentDecision.grade,
        }}
      >
        {/* Only the fields a notice reads: CaseNotices is a client component, so anything passed here reaches the browser. */}
        <CaseNotices
          detail={{
            status: application.status,
            offer: application.offer,
            approverDecisions: application.approverDecisions,
            loanAccount: application.loanAccount,
          }}
        >
          {panels.recheck ? <RecheckPanel application={application} idempotencyKey={idempotencyKey} /> : null}
          {panels.recommendation ? (
            <RecommendationPanel application={application} idempotencyKey={idempotencyKey} />
          ) : null}
          {panels.approver ? (
            <ApproverPanel
              application={application}
              idempotencyKey={idempotencyKey}
              monthlyRatePercent={application.pricing?.monthlyAddOnRatePercent ?? null}
            />
          ) : null}
          {panels.offer ? <OfferPanel application={application} idempotencyKey={idempotencyKey} /> : null}

          {panels.booking ? <BookingPanel application={application} idempotencyKey={idempotencyKey} /> : null}
          {panels.bookingCheck ? (
            <BookingCheckPanel application={application} idempotencyKey={idempotencyKey} />
          ) : null}
          {panels.bookingFailure ? (
            <BookingFailurePanel application={application} idempotencyKey={idempotencyKey} />
          ) : null}
          {panels.disbursement ? (
            <DisbursementPanel application={application} idempotencyKey={idempotencyKey} />
          ) : null}
          {panels.loanAccount !== null ? <LoanAccountPanel loanAccount={panels.loanAccount} /> : null}
          {panels.recordsAgree !== null ? <RecordsAgreePanel recordsAgree={panels.recordsAgree} /> : null}
        </CaseNotices>
      </RecheckNoticeSourceProvider>

      {panels.reviewHistory ? (
        <PanelCard id={SECTION_IDS.review} title={application.actions.decide ? 'Earlier on this case' : 'Review'}>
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
              <time dateTime={consent.givenAt} className="font-mono text-sm text-muted-foreground">
                {formatInstant(consent.givenAt)}
              </time>
              <span className="break-words text-sm">Recorded by {consent.recordedBy}</span>
            </li>
          ))}
        </ul>
      </PanelCard>

      <PanelCard id={SECTION_IDS.decision} title="Decision summary">
        <RecheckResult current={currentDecision} />
        <FactList>
          <Fact label="Score">{formatScore(figures.score)}</Fact>
          <Fact label="Grade">
            {figures.grade === null ? NO_VALUE : <GradeBadge grade={figures.grade} />}
          </Fact>
        </FactList>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Reasons</h3>
          <ReasonList reasons={figures.reasons} />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Rule results</h3>
          <RuleResultList rules={figures.rules} />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Score breakdown</h3>
          <ScoreBreakdown breakdown={figures.scoreBreakdown} />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Recommended terms</h3>
          <RecommendedTerms terms={figures.recommendedTerms} />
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
          {figures.services.length === 0 ? (
            <p className="text-sm text-muted-foreground">No service was called for this decision.</p>
          ) : (
            <ul role="list" className="flex flex-col gap-2">
              {figures.services.map((result) => (
                <ServiceResult key={result.service} result={result} />
              ))}
            </ul>
          )}
        </div>
        <EarlierDecisionRecords records={application.decisionRecords} currentId={currentDecision.id} />
      </PanelCard>

      <PanelCard id="record-heading" title="Decision record">
        <p className="text-sm text-muted-foreground">
          {currentDecision.kind === DecisionRecordKind.Recheck
            ? 'The record is stored once and never changed. This is the automated decision: it holds the inputs below, and its service results are listed under Earlier decision records in the Decision summary. The re-check is a record of its own, and the replay check re-runs the latest record.'
            : 'The record is stored once and never changed. It holds the inputs below and the service results above.'}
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
        <Link href="?replay=1" className={LINK_CLASS}>
          Run replay check
        </Link>
        {replay}
      </PanelCard>

      <PanelCard id={SECTION_IDS.history} title="History">
        <HistoryTimeline events={application.history} />
      </PanelCard>
    </main>
  );
}
