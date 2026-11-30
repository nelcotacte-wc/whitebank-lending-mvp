import { getCreditPolicy } from '@/lib/api-client';
import { ReadOnlyPage } from '../_read-only/read-only-page';
import { PolicyJumpLinks, ProductPanel, REPLAY_LINE, RuleSetPanel, ScorecardPanel } from './credit-policy-sections';

/** The versions in force, by name. Read only: there is nothing here that changes the policy. */
export default function CreditPolicyPage() {
  return (
    <ReadOnlyPage
      title="Credit policy"
      path="/credit-policy"
      read={getCreditPolicy}
      render={(policy) => (
        <>
          <p className="-mt-3 text-sm text-muted-foreground">{REPLAY_LINE}</p>
          <PolicyJumpLinks policy={policy} />
          <ProductPanel product={policy.product} />
          <RuleSetPanel ruleSet={policy.ruleSet} />
          <ScorecardPanel scorecard={policy.scorecard} gradeMinimumScores={policy.ruleSet.gradeMinimumScores} />
        </>
      )}
    />
  );
}
