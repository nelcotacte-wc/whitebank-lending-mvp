import { type ApplicationDetail, NO_RECOMMENDED_AMOUNT_NOTE, type ServiceResultView } from '@whitebank-lending-mvp/core/api';
import {
  Fact,
  FactList,
  formatInstant,
  formatScore,
  GradeBadge,
  Money,
  ReasonList,
  RuleResultList,
  ScoreBreakdown,
  SimulatedBadge,
} from '@whitebank-lending-mvp/ui';
import { NO_VALUE } from '../../no-value';
import { currentFigures } from './current-decision';
import { PanelCard } from './panel-card';
import { EarlierDecisionRecords, RecheckResult } from './recheck-record-summary';
import { SECTION_IDS } from './section-ids';
import { availabilityText, moneyDetailAmount, serviceDetailText } from './service-detail-text';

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
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="min-w-0 break-words text-[14.5px] font-bold">{result.serviceName}</h4>
        <SimulatedBadge />
      </div>
      <p className="break-words text-[13px] text-muted-foreground">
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
    <p className="text-[14.5px] font-bold">
      <Money amount={terms.amount} /> over {terms.tenorMonths} months
      {terms.note ? <span className="block text-sm text-muted-foreground">{terms.note}</span> : null}
    </p>
  );
}

export interface DecisionTabProps {
  readonly application: ApplicationDetail;
}

/** The Decision tab: the current decision's figures, versions and service results. */
export function DecisionTab({ application }: DecisionTabProps) {
  const { currentDecision } = application;
  const figures = currentFigures(application);
  const { versions } = figures;
  return (
    <PanelCard id={SECTION_IDS.decision} title="Decision summary">
      <RecheckResult current={currentDecision} />
      <FactList>
        <Fact label="Score">{formatScore(figures.score)}</Fact>
        <Fact label="Grade">{figures.grade === null ? NO_VALUE : <GradeBadge grade={figures.grade} />}</Fact>
      </FactList>
      <div className="flex flex-col gap-2">
        <h3 className="font-display text-[19px] font-semibold">Reasons</h3>
        <ReasonList reasons={figures.reasons} />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-display text-[19px] font-semibold">Rule results</h3>
        <RuleResultList rules={figures.rules} />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-display text-[19px] font-semibold">Score breakdown</h3>
        <ScoreBreakdown breakdown={figures.scoreBreakdown} />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-display text-[19px] font-semibold">Recommended terms</h3>
        <RecommendedTerms terms={figures.recommendedTerms} />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-display text-[19px] font-semibold">Versions used</h3>
        <FactList>
          <Fact label="Product">{versions.product}</Fact>
          <Fact label="Rule set">{versions.ruleSet}</Fact>
          <Fact label="Scorecard">{versions.scorecard}</Fact>
          <Fact label="Engine">{versions.engine}</Fact>
        </FactList>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-display text-[19px] font-semibold">Service results</h3>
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
  );
}
