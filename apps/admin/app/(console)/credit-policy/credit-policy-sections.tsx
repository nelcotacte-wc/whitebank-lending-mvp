import type { AdminCreditPolicyView } from '@whitebank-lending-mvp/core/api';
import { CasePanel, Fact, FactList, GradeBadge, Money } from '@whitebank-lending-mvp/ui';
import type { ReactNode } from 'react';
import { conditionText, isGrade, percentText, pointsText, rateText, ratioText } from './credit-policy-text';

export const REPLAY_LINE = 'Every decision records the product, rule set and scorecard versions it used, so it can be replayed.';

const PRODUCT_ID = 'policy-product';
const RULE_SET_ID = 'policy-rule-set';
const SCORECARD_ID = 'policy-scorecard';

type Policy = AdminCreditPolicyView;

const CHIP =
  'inline-flex min-h-touch items-center rounded-md border border-border bg-card px-3.5 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/** Jump links to the three panels, in reading order: product, rules, score. They wrap on a phone. */
export function PolicyJumpLinks({ policy }: { readonly policy: Policy }) {
  const links = [
    { id: PRODUCT_ID, name: policy.product.name },
    { id: RULE_SET_ID, name: policy.ruleSet.name },
    { id: SCORECARD_ID, name: policy.scorecard.name },
  ];
  return (
    <nav aria-label="Policy sections">
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {links.map((link) => (
          <li key={link.id}>
            <a href={`#${link.id}`} className={CHIP}>
              {link.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function VersionPill({ children }: { readonly children: ReactNode }) {
  return <span className="rounded-md border border-border bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground">{children}</span>;
}

function SubHeading({ children }: { readonly children: ReactNode }) {
  return <h3 className="m-0 text-sm font-bold">{children}</h3>;
}

function Rule() {
  return <hr className="m-0 border-border" />;
}

const TILE_LIST = 'm-0 grid list-none grid-cols-5 gap-2 p-0';
const TILE = 'flex min-w-0 flex-col items-center gap-1 rounded-md border border-border bg-muted px-1 py-2.5 text-center';

function GradeMark({ grade }: { readonly grade: string }) {
  return isGrade(grade) ? <GradeBadge grade={grade} /> : <span className="font-semibold">Grade {grade}</span>;
}

export function ProductPanel({ product }: { readonly product: Policy['product'] }) {
  return (
    <CasePanel id={PRODUCT_ID} title={product.name} pillInline pill={<VersionPill>{`Product ${product.code} · version v${product.version}`}</VersionPill>}>
      <FactList className="lg:grid-cols-4">
        <Fact label="Amount">
          <Money amount={product.minAmount} /> to <Money amount={product.maxAmount} />
        </Fact>
        <Fact label="Tenor">
          {product.minTenorMonths} to {product.maxTenorMonths} months
        </Fact>
        <Fact label="Auto-approval limit">
          <Money amount={product.autoApprovalLimit} />
        </Fact>
        <Fact label="Processing fee">{percentText(product.processingFeeRate)} of the amount</Fact>
      </FactList>
      <Rule />
      <SubHeading>Monthly rate by grade</SubHeading>
      <ul className={TILE_LIST} aria-label="Monthly rate by grade">
        {product.gradeRates.map((rate) => (
          <li key={rate.grade} className={TILE}>
            <GradeMark grade={rate.grade} />
            <span className="text-sm font-bold sm:text-base">{rateText(rate.monthlyRate)}</span>
          </li>
        ))}
      </ul>
    </CasePanel>
  );
}

function RuleCard({ tone, mark, heading, children }: { readonly tone: 'knockout' | 'referral'; readonly mark: string; readonly heading: string; readonly children: ReactNode }) {
  const border = tone === 'knockout' ? 'border-t-destructive' : 'border-t-warning';
  const circle = tone === 'knockout' ? 'bg-destructive text-destructive-foreground' : 'bg-warning text-warning-foreground';
  return (
    <div className={`flex min-w-0 flex-col gap-1 rounded-md border border-t-2 border-border bg-card p-4 ${border}`}>
      <div className="flex items-center gap-2 pb-2">
        <span aria-hidden="true" className={`inline-flex size-5 flex-none items-center justify-center rounded-full text-xs font-bold ${circle}`}>
          {mark}
        </span>
        <h3 className="m-0 min-w-0 break-words text-[0.9375rem] font-bold">{heading}</h3>
      </div>
      {children}
    </div>
  );
}

const RULE_LIST = 'm-0 flex list-none flex-col p-0 text-sm';
const RULE_ROW = 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-border py-2.5';

const BAND = 'flex min-w-0 flex-col gap-0.5 p-3 text-sm';

export function RuleSetPanel({ ruleSet }: { readonly ruleSet: Policy['ruleSet'] }) {
  return (
    <CasePanel id={RULE_SET_ID} title={ruleSet.name} pillInline pill={<VersionPill>{`version ${ruleSet.version}`}</VersionPill>}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
        <RuleCard tone="knockout" mark={'✕'} heading="Knockouts (the application is declined)">
          <ul className={RULE_LIST}>
            {ruleSet.knockouts.map((knockout) => (
              <li key={knockout.description} className={RULE_ROW}>
                <span className="min-w-0 break-words">{knockout.description}</span>
              </li>
            ))}
          </ul>
        </RuleCard>
        <RuleCard tone="referral" mark="!" heading="Referral triggers (a person decides)">
          <ul className={RULE_LIST}>
            {ruleSet.referralTriggers.map((trigger) => (
              <li key={trigger.description} className={RULE_ROW}>
                <span className="min-w-0 break-words">{trigger.description}</span>
                {trigger.threshold === null ? null : (
                  <span className="rounded-md border border-border bg-card px-2 py-0.5 text-xs font-semibold">limit {ratioText(trigger.threshold)}</span>
                )}
              </li>
            ))}
          </ul>
        </RuleCard>
      </div>
      <Rule />
      <SubHeading>Decision bands</SubHeading>
      <ul className="m-0 flex list-none overflow-hidden rounded-md border border-border p-0" aria-label="Decision bands">
        <li className={`${BAND} flex-[3] bg-destructive-soft text-destructive-soft-foreground`}>
          <strong>Decline</strong>
          <span className="break-words">Below score {ruleSet.bands.referFromScore}</span>
        </li>
        <li className={`${BAND} flex-[3] bg-warning-soft text-warning-soft-foreground`}>
          <strong>Refer</strong>
          <span className="break-words">From score {ruleSet.bands.referFromScore} up to the approve score</span>
        </li>
        <li className={`${BAND} flex-[2] bg-success-soft text-success-soft-foreground`}>
          <strong>Approve</strong>
          <span className="break-words">From score {ruleSet.bands.approveFromScore}</span>
        </li>
      </ul>
      <p className="m-0 text-sm text-muted-foreground">Knockouts and referral triggers apply first, whatever the score.</p>
    </CasePanel>
  );
}

function FactorCard({ factor }: { readonly factor: Policy['scorecard']['factors'][number] }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-md border border-border bg-card">
      <h4 className="m-0 border-b border-border bg-muted px-3.5 py-2.5 text-sm font-bold">{factor.label}</h4>
      <table className="w-full table-fixed border-collapse text-left text-sm">
        <caption className="sr-only">{`${factor.label}: points`}</caption>
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th scope="col" className="px-3.5 py-1.5 font-medium">Condition</th>
            <th scope="col" className="w-20 px-3.5 py-1.5 text-right font-medium">Points</th>
          </tr>
        </thead>
        <tbody>
          {factor.points.map((line) => (
            <tr key={line.label} className="border-t border-border">
              <td className="min-w-0 break-words px-3.5 py-2.5 align-top">{conditionText(line)}</td>
              <td className={`px-3.5 py-2.5 text-right align-top font-bold tabular-nums ${line.points < 0 ? 'text-destructive' : 'text-foreground'}`}>
                {pointsText(line.points)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ScorecardPanel({ scorecard, gradeMinimumScores }: { readonly scorecard: Policy['scorecard']; readonly gradeMinimumScores: Policy['ruleSet']['gradeMinimumScores'] }) {
  return (
    <CasePanel id={SCORECARD_ID} title={scorecard.name} pillInline pill={<VersionPill>{`version ${scorecard.version}`}</VersionPill>}>
      <FactList>
        <Fact label="Base points">{scorecard.basePoints}</Fact>
        <Fact label="Recommended amount">
          {scorecard.recommendedAmount.incomeMultiple} times monthly income, rounded down to <Money amount={scorecard.recommendedAmount.roundDownTo} />
        </Fact>
      </FactList>
      <Rule />
      <SubHeading>Lowest score for each grade</SubHeading>
      <ul className={TILE_LIST} aria-label="Lowest score for each grade">
        {gradeMinimumScores.map((grade) => (
          <li key={grade.grade} className={TILE}>
            <GradeMark grade={grade.grade} />
            <span className="text-xs text-muted-foreground">from</span>
            <span className="text-sm font-bold sm:text-base">{grade.minScore}</span>
          </li>
        ))}
      </ul>
      <Rule />
      <SubHeading>Points by characteristic</SubHeading>
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 lg:grid-cols-3">
        {scorecard.factors.map((factor) => (
          <FactorCard key={factor.label} factor={factor} />
        ))}
      </div>
    </CasePanel>
  );
}
