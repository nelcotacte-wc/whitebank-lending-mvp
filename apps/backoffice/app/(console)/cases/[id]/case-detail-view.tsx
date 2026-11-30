import { type ApplicationDetail, ApplicationStatus, type Role } from '@whitebank-lending-mvp/core/api';
import { Fact, FactList, formatAge, type CaseTabKey, CaseTabs, DEFAULT_CASE_TAB, LINK_CLASS, ProgressRow, StatusPill } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { DecisionTab } from './decision-tab';
import { HistoryTab } from './history-tab';
import { personDecisionLine } from './notice-text';
import { OverviewTab } from './overview-tab';
import { RecordTab } from './record-tab';

export interface CaseDetailViewProps {
  readonly application: ApplicationDetail;
  /** The tab that is open (`?tab=`); only its content is rendered. */
  readonly tab?: CaseTabKey;
  /** The replay result, present only on the Decision record tab when `?replay=1` was requested. */
  readonly replay?: ReactNode;
  /** The key a recommendation, decision, acceptance or booking step sent from this render carries. */
  readonly idempotencyKey: string;
  /** The signed-in role, named in the Overview's "Next step · <role>" eyebrow. */
  readonly viewerRole?: Role | undefined;
}

/** A case went through review when its history has an entry from or to REFERRED (design D5). */
function wentThroughReview(application: ApplicationDetail): boolean {
  return application.history.some(
    (event) => event.fromStatus === ApplicationStatus.Referred || event.toStatus === ApplicationStatus.Referred,
  );
}

/** The whole case: the header and tab bar, then only the open tab. */
export function CaseDetailView({ application, tab = DEFAULT_CASE_TAB, replay, idempotencyKey, viewerRole }: CaseDetailViewProps) {
  const personDecision = personDecisionLine(application);
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-8 md:p-0">
      <header className="flex flex-col gap-3">
        <Link href="/cases" className={LINK_CLASS}>
          <span aria-hidden="true" className="mr-1.5">←</span>
          Back to cases
        </Link>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          <h1 className="m-0 min-w-0 break-words rounded-sm border border-border bg-card px-2 py-0.5 font-mono text-[0.9375rem] font-semibold">
            {application.reference}
          </h1>
          <StatusPill status={application.status} />
        </div>
        <FactList className="sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]">
          <Fact label="Applicant">{application.applicant.displayName}</Fact>
          <Fact label="Customer reference">
            <span className="font-mono">{application.applicant.customerReference}</span>
          </Fact>
          <Fact label="Age">{formatAge(application.applicant.ageYears)}</Fact>
          <Fact label="Product">{application.productLabel}</Fact>
          {personDecision !== null ? <Fact label="Decision by a person">{personDecision}</Fact> : null}
        </FactList>
        <ProgressRow status={application.status} wentThroughReview={wentThroughReview(application)} />
      </header>

      <CaseTabs active={tab} basePath={`/cases/${application.id}`} linkComponent={Link} />

      {tab === 'overview' ? (
        <OverviewTab application={application} idempotencyKey={idempotencyKey} viewerRole={viewerRole} />
      ) : null}

      {tab === 'decision' ? <DecisionTab application={application} /> : null}

      {tab === 'record' ? <RecordTab application={application} replay={replay} /> : null}

      {tab === 'history' ? <HistoryTab events={application.history} /> : null}
    </main>
  );
}
