import { type ApplicationDetail, ApplicationStatus, CONSENT_CHANNEL_LABELS, CONSENT_LABELS, ROLE_LABELS, Role } from '@whitebank-lending-mvp/core/api';
import { cn, Fact, FactList, formatInstant, Money, OutcomeBanner } from '@whitebank-lending-mvp/ui';
import { ApproverPanel } from './approver-panel';
import { BookingCheckPanel } from './booking-check-panel';
import { BookingFailurePanel } from './booking-failure-panel';
import { BookingPanel } from './booking-panel';
import { retryHelps } from './booking-text';
import { CaseNotices } from './case-notices';
import { DisbursementPanel } from './disbursement-panel';
import { LoanAccountPanel } from './loan-account-panel';
import { NextStep, NextStepCard, nextStepCard } from './next-step';
import { OfferPanel } from './offer-panel';
import { PanelCard } from './panel-card';
import { RecheckNoticeSourceProvider } from './recheck-notice-source';
import { RecheckPanel } from './recheck-panel';
import { RecommendationPanel } from './recommendation-panel';
import { RecordsAgreePanel } from './records-agree-panel';
import { ReviewHistory } from './review-summaries';
import { SECTION_IDS } from './section-ids';
import { hasActionPanel as viewerHasActionPanel, railPanels, shownPanels } from './shown-panels';

export interface OverviewTabProps {
  readonly application: ApplicationDetail;
  /** The key a recommendation, decision, acceptance or booking step sent from this render carries. */
  readonly idempotencyKey: string;
  /** The signed-in role, for the "Next step · <role>" eyebrow. Without it the eyebrow says "Next step". */
  readonly viewerRole?: Role | undefined;
}

/** The Overview tab: the outcome banner, the Next step area, then the information panels (design D3). */
export function OverviewTab({ application, idempotencyKey, viewerRole }: OverviewTabProps) {
  const { decision, currentDecision } = application;
  const panels = shownPanels(application);
  const rail = railPanels(application, viewerRole);
  const hasActionPanel = viewerHasActionPanel(application, viewerRole);
  const hasRailPanel = Object.values(rail).some(Boolean);
  const status = application.status;
  const retryable = status === ApplicationStatus.BookingFailed || status === ApplicationStatus.Booked;
  const card = nextStepCard({
    status,
    hasActionPanel,
    offerPrepared: application.offer !== null && application.acceptance === null,
    noTermsToOffer: viewerRole === Role.LoanOfficer && application.offer === null && !application.actions.prepareOffer,
    ...(retryable ? { retryHelps: retryHelps(application) } : {}),
  });
  const showsRail = hasRailPanel || card !== null;
  const roleLabel = viewerRole === undefined ? undefined : ROLE_LABELS[viewerRole];

  const recheck = panels.recheck ? <RecheckPanel application={application} idempotencyKey={idempotencyKey} /> : null;
  const recommendation = panels.recommendation ? (
    <RecommendationPanel application={application} idempotencyKey={idempotencyKey} />
  ) : null;
  const approver = panels.approver ? (
    <ApproverPanel
      application={application}
      idempotencyKey={idempotencyKey}
      monthlyRatePercent={application.pricing?.monthlyAddOnRatePercent ?? null}
    />
  ) : null;
  const offer = panels.offer ? <OfferPanel application={application} idempotencyKey={idempotencyKey} /> : null;
  const booking = panels.booking ? <BookingPanel application={application} idempotencyKey={idempotencyKey} /> : null;
  const bookingCheck = panels.bookingCheck ? <BookingCheckPanel application={application} idempotencyKey={idempotencyKey} /> : null;
  const bookingFailure = panels.bookingFailure ? (
    <BookingFailurePanel application={application} idempotencyKey={idempotencyKey} />
  ) : null;
  const disbursement = panels.disbursement ? <DisbursementPanel application={application} idempotencyKey={idempotencyKey} /> : null;

  return (
    <div className="flex flex-col gap-4">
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
          <OutcomeBanner outcome={decision.outcome} score={decision.score} grade={decision.grade} reasons={decision.reasons} />

          <div className={cn('grid grid-cols-1 gap-4', showsRail ? 'lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:items-start' : '')}>
            {showsRail ? (
              <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-start-1">
                {hasRailPanel ? (
                  <NextStep roleLabel={roleLabel} showEyebrow={hasActionPanel}>
                    {rail.recheck ? recheck : null}
                    {rail.recommendation ? recommendation : null}
                    {rail.approver ? approver : null}
                    {rail.offer ? offer : null}
                    {rail.booking ? booking : null}
                    {rail.bookingCheck ? bookingCheck : null}
                    {rail.bookingFailure ? bookingFailure : null}
                    {rail.disbursement ? disbursement : null}
                  </NextStep>
                ) : null}
                {card !== null ? <NextStepCard card={card} /> : null}
              </div>
            ) : null}

            <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1">
              {rail.offer ? null : offer}
              {rail.bookingCheck ? null : bookingCheck}
              {rail.bookingFailure ? null : bookingFailure}
              {rail.disbursement ? null : disbursement}
              {panels.loanAccount !== null ? <LoanAccountPanel loanAccount={panels.loanAccount} /> : null}
              {panels.recordsAgree !== null ? <RecordsAgreePanel recordsAgree={panels.recordsAgree} /> : null}

              {panels.reviewHistory ? (
                <PanelCard id={SECTION_IDS.review} title={application.actions.decide ? 'Earlier on this case' : 'Review'}>
                  <ReviewHistory application={application} />
                </PanelCard>
              ) : null}

              <PanelCard id="request-heading" title="Request and income">
                <p className="m-0 text-lg font-semibold">
                  <Money amount={application.amount} /> over {application.tenorMonths} months
                </p>
                <FactList className="sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]">
                  <Fact label="Declared monthly income">
                    <Money amount={application.declaredMonthlyIncome} />
                  </Fact>
                  <Fact label="Verified monthly income">
                    <Money amount={application.verifiedMonthlyIncome} />
                  </Fact>
                </FactList>
              </PanelCard>

              <PanelCard id="consents-heading" title="Consents">
                <ul role="list" className="m-0 flex list-none flex-col p-0">
                  {application.consents.map((consent) => (
                    <li key={consent.type} className="flex flex-col gap-1 border-t border-secondary py-3 first:border-t-0 first:pt-0">
                      <span className="break-words font-bold">{CONSENT_LABELS[consent.type]}</span>
                      <span className="break-words text-sm text-muted-foreground">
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
            </div>
          </div>
        </CaseNotices>
      </RecheckNoticeSourceProvider>
    </div>
  );
}
