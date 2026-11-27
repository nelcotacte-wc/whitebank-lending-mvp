import type { CreditBureauReport, KycAmlResult } from '@whitebank-lending-mvp/contracts';
import {
  DecisionOutcome,
  type DerivedValuesView,
  formatAmount,
  MoneyDecimal,
  NO_RECOMMENDED_AMOUNT_NOTE,
  ReasonCode,
  type ReasonInstance,
  type ReasonParameters,
  type RecommendedTermsView,
  type RuleKind,
  RuleId,
  type RuleResult,
  type RuleResultView,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import type { KnockoutRule, ReferralTrigger, RuleSetDefinition } from '../../rule-sets/rule-set-definition';
import type { ScorecardDefinition } from '../../scorecards/scorecard-definition';
import { bandForScore, gradeForScore, RATIO_PLACES, scoreApplication } from './score';
import type { DecisionEvaluation, DecisionInput, DecisionProduct, DecisionResult } from './types';

/**
 * Stored on every decision record. A change in engine logic that would change
 * an outcome bumps it, and replay refuses a record whose version it does not
 * implement (design D5).
 */
export const ENGINE_VERSION = 'engine-v1';

/** The `identity_verified` rule passes only when the KYC/AML service reports the identity as verified. */
const IDENTITY_THRESHOLD = 'verified';

/** What the service-availability rules compare against. */
const AVAILABLE = 'available';

/** One rule that was run and the reason it gave, if it fired. */
interface CheckOutcome {
  readonly rule: RuleResultView;
  readonly reason: ReasonInstance | null;
}

interface Evaluated {
  readonly rules: readonly RuleResultView[];
  readonly reasons: readonly ReasonInstance[];
}

/** The values every check reads, derived once from the input. */
interface Facts {
  readonly application: DecisionInput['application'];
  readonly services: DecisionInput['services'];
  readonly bureau: CreditBureauReport | null;
  readonly kyc: KycAmlResult | null;
  readonly amount: MoneyDecimal;
  readonly declared: MoneyDecimal;
  readonly verified: MoneyDecimal;
  /** Exact ratio; null when the bureau gave no answer. */
  readonly dti: MoneyDecimal | null;
  readonly incomeVariance: MoneyDecimal;
  readonly derived: DerivedValuesView;
}

function reason<Code extends ReasonCode>(code: Code, params: ReasonParameters[Code]): ReasonInstance {
  return { code, params } as ReasonInstance;
}

function rule(
  id: RuleId,
  kind: RuleKind,
  result: RuleResult,
  value: string | null,
  threshold: string | null,
): RuleResultView {
  return { id, kind, result, value, threshold };
}

/** `flaggedResult` when the rule fired, `pass` when it did not, `not_evaluated` when its data was missing. */
function ruleOutcome(evaluated: boolean, flagged: boolean, flaggedResult: 'fail' | 'warn'): RuleResult {
  if (!evaluated) {
    return 'not_evaluated';
  }
  return flagged ? flaggedResult : 'pass';
}

/** The stored value of a rule with two outcomes; null when it was not evaluated. */
function flaggedValue(evaluated: boolean, flagged: boolean, whenFlagged: string, whenClear: string): string | null {
  if (!evaluated) {
    return null;
  }
  return flagged ? whenFlagged : whenClear;
}

function scoreText(score: number | null): string | null {
  return score === null ? null : String(score);
}

function amountOf(value: DecisionProduct['minAmount']): MoneyDecimal {
  return typeof value === 'string' ? toDecimal(value) : value;
}

function collect(outcomes: readonly CheckOutcome[]): Evaluated {
  return {
    rules: outcomes.map((outcome) => outcome.rule),
    reasons: outcomes.flatMap((outcome) => (outcome.reason ? [outcome.reason] : [])),
  };
}

/**
 * Decides one application. Pure: the same input, rule set, scorecard and
 * product always give the same result, and nothing is read or written.
 *
 * Order (design D5): derived values, knockouts, score, decline band,
 * triggers, outcome, recommended terms. Comparisons are exact and "above"
 * is strict.
 */
export function decide(
  input: DecisionInput,
  ruleSet: RuleSetDefinition,
  scorecard: ScorecardDefinition,
  product: DecisionProduct,
): DecisionResult {
  const facts = deriveFacts(input);
  const { derived } = facts;

  const knockouts = collect(ruleSet.knockouts.map((knockout) => evaluateKnockout(knockout, facts)));
  if (knockouts.reasons.length > 0) {
    return finish({
      outcome: DecisionOutcome.AutoDeclined,
      score: null,
      grade: null,
      evaluation: {
        derived,
        rules: [...knockouts.rules, ...unscoredRules(ruleSet)],
        scoreBreakdown: null,
        reasons: knockouts.reasons,
        recommendedTerms: null,
      },
    });
  }

  // Scored only with bureau data.
  const { bureau, dti } = facts;
  const scoreBreakdown = bureau && dti ? scoreApplication(scorecard, bureau, dti, facts.application.employmentType) : null;
  const score = scoreBreakdown ? scoreBreakdown.total : null;
  const grade = score === null ? null : gradeForScore(score, ruleSet.grades);

  if (score !== null && bandForScore(score, ruleSet.bands) === 'decline') {
    return finish({
      outcome: DecisionOutcome.AutoDeclined,
      score,
      grade,
      evaluation: {
        derived,
        rules: [
          ...knockouts.rules,
          declineBandRule(ruleSet, score, true),
          ...unscoredRules(ruleSet, RuleId.DeclineBand),
        ],
        scoreBreakdown,
        reasons: [reason(ReasonCode.DeclineScoreBand, { score, referMinScore: ruleSet.bands.referMinScore })],
        recommendedTerms: null,
      },
    });
  }

  const triggers = evaluateTriggers(facts, ruleSet, product, score);
  // Unavailable-service reasons come first, so the first reason names the outage.
  const outcome = triggers.reasons.length > 0 ? DecisionOutcome.Referred : DecisionOutcome.AutoApproved;
  const recommendedTerms = recommend(facts.application.tenorMonths, facts.amount, facts.verified, scorecard, product);

  return finish({
    outcome,
    score,
    grade,
    evaluation: {
      derived,
      rules: [...knockouts.rules, ...triggers.rules],
      scoreBreakdown,
      reasons: triggers.reasons,
      recommendedTerms,
    },
  });
}

function deriveFacts(input: DecisionInput): Facts {
  const { application, services } = input;
  const bureau = services.creditBureau.status === 'available' ? services.creditBureau.result : null;
  const kyc = services.kycAml.status === 'available' ? services.kycAml.result : null;

  const declared = toDecimal(application.declaredMonthlyIncome);
  const verified = toDecimal(application.verifiedMonthlyIncome);
  if (!verified.greaterThan(0)) {
    throw new RangeError('Verified monthly income must be above zero');
  }

  const dti = bureau ? toDecimal(bureau.monthlyObligations).dividedBy(verified) : null;
  const incomeVariance = declared.minus(verified).abs().dividedBy(verified);
  return {
    application,
    services,
    bureau,
    kyc,
    amount: toDecimal(application.amount),
    declared,
    verified,
    dti,
    incomeVariance,
    derived: {
      debtToIncome: dti ? dti.toFixed(RATIO_PLACES) : null,
      incomeVariance: incomeVariance.toFixed(RATIO_PLACES),
    },
  };
}

// ---------------------------------------------------------------------------
// Knockouts: a failed one declines, with the data available.
// ---------------------------------------------------------------------------

function evaluateKnockout(knockout: KnockoutRule, facts: Facts): CheckOutcome {
  switch (knockout.id) {
    case RuleId.Age: {
      const { minAge, maxAge } = knockout;
      const { ageYears } = facts.application;
      const failed = ageYears < minAge || ageYears > maxAge;
      return {
        rule: rule(RuleId.Age, 'knockout', ruleOutcome(true, failed, 'fail'), String(ageYears), `${minAge}-${maxAge}`),
        reason: failed ? reason(ReasonCode.KoAge, { ageYears, minAge, maxAge }) : null,
      };
    }
    case RuleId.Sanctions: {
      const evaluated = facts.kyc !== null;
      const failed = facts.kyc !== null && facts.kyc.sanctionsMatch !== null;
      return {
        rule: rule(
          RuleId.Sanctions,
          'knockout',
          ruleOutcome(evaluated, failed, 'fail'),
          flaggedValue(evaluated, failed, 'match', 'clear'),
          'clear',
        ),
        reason: failed ? reason(ReasonCode.KoSanctions, {}) : null,
      };
    }
    case RuleId.ExistingDefault: {
      const evaluated = facts.bureau !== null;
      const failed = facts.bureau !== null && facts.bureau.existingDefault;
      return {
        rule: rule(
          RuleId.ExistingDefault,
          'knockout',
          ruleOutcome(evaluated, failed, 'fail'),
          flaggedValue(evaluated, failed, 'yes', 'no'),
          'no',
        ),
        reason: failed ? reason(ReasonCode.KoExistingDefault, {}) : null,
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Bands and triggers
// ---------------------------------------------------------------------------

function declineBandThreshold(ruleSet: RuleSetDefinition): string {
  return `>= ${ruleSet.bands.referMinScore}`;
}

function referBandThreshold(ruleSet: RuleSetDefinition): string {
  return `${ruleSet.bands.referMinScore}-${ruleSet.bands.approveMinScore - 1}`;
}

/** The decline band is part of every rule set. It fails when the score is below the referral minimum. */
function declineBandRule(ruleSet: RuleSetDefinition, score: number | null, declined: boolean): RuleResultView {
  return rule(
    RuleId.DeclineBand,
    'band',
    ruleOutcome(score !== null, declined, 'fail'),
    scoreText(score),
    declineBandThreshold(ruleSet),
  );
}

/**
 * Every rule after the knockouts as "not evaluated", in the order a scored
 * decision lists them, except the one named (a decline on the band records its
 * own result for that rule).
 */
function unscoredRules(ruleSet: RuleSetDefinition, except?: RuleId): RuleResultView[] {
  const configured = ruleSet.referralTriggers.map((trigger) => rule(trigger.id, 'trigger', 'not_evaluated', null, null));
  const referBandConfigured = ruleSet.referralTriggers.some((trigger) => trigger.id === RuleId.ReferBand);
  const implicitReferBand = referBandConfigured
    ? []
    : [rule(RuleId.ReferBand, 'trigger', 'not_evaluated', null, referBandThreshold(ruleSet))];
  const rules = [
    declineBandRule(ruleSet, null, false),
    ...configured,
    ...implicitReferBand,
    rule(RuleId.BureauUnavailable, 'trigger', 'not_evaluated', null, null),
    rule(RuleId.KycAmlUnavailable, 'trigger', 'not_evaluated', null, null),
    rule(RuleId.IdentityVerified, 'trigger', 'not_evaluated', null, IDENTITY_THRESHOLD),
  ];
  return rules.filter((entry) => entry.id !== except);
}

/**
 * Decline band, configured triggers, the referral band (always part of the
 * rule set: a score in it is never approved) and the service rules. An
 * unavailable service, or an identity that is not verified, always adds a
 * reason, so the case can never be approved.
 */
function evaluateTriggers(
  facts: Facts,
  ruleSet: RuleSetDefinition,
  product: DecisionProduct,
  score: number | null,
): Evaluated {
  const referBandConfigured = ruleSet.referralTriggers.some((trigger) => trigger.id === RuleId.ReferBand);
  const configured = collect([
    ...ruleSet.referralTriggers.map((trigger) => evaluateTrigger(trigger, facts, ruleSet, product, score)),
    ...(referBandConfigured ? [] : [referBandTrigger(ruleSet, score)]),
  ]);
  const services = collect(evaluateServiceTriggers(facts));
  return {
    rules: [declineBandRule(ruleSet, score, false), ...configured.rules, ...services.rules],
    reasons: [...services.reasons, ...configured.reasons],
  };
}

function evaluateTrigger(
  trigger: ReferralTrigger,
  facts: Facts,
  ruleSet: RuleSetDefinition,
  product: DecisionProduct,
  score: number | null,
): CheckOutcome {
  switch (trigger.id) {
    case RuleId.Dti:
      return debtToIncomeTrigger(facts, trigger.maxRatio);
    case RuleId.IncomeMismatch:
      return incomeMismatchTrigger(facts, trigger.maxVariance);
    case RuleId.ThinFile:
      return thinFileTrigger(facts);
    case RuleId.AboveAutoLimit:
      return aboveAutoLimitTrigger(facts, product);
    case RuleId.ReferBand:
      return referBandTrigger(ruleSet, score);
  }
}

function debtToIncomeTrigger(facts: Facts, maxRatio: string): CheckOutcome {
  const { dti } = facts;
  if (dti === null) {
    return { rule: rule(RuleId.Dti, 'trigger', 'not_evaluated', null, maxRatio), reason: null };
  }
  const ratio = dti.toFixed(RATIO_PLACES);
  const triggered = dti.greaterThan(toDecimal(maxRatio));
  return {
    rule: rule(RuleId.Dti, 'trigger', ruleOutcome(true, triggered, 'warn'), ratio, maxRatio),
    reason: triggered ? reason(ReasonCode.RefDti, { dti: ratio, maxRatio }) : null,
  };
}

function incomeMismatchTrigger(facts: Facts, maxVariance: string): CheckOutcome {
  const { incomeVariance } = facts.derived;
  const triggered = facts.incomeVariance.greaterThan(toDecimal(maxVariance));
  return {
    rule: rule(RuleId.IncomeMismatch, 'trigger', ruleOutcome(true, triggered, 'warn'), incomeVariance, maxVariance),
    reason: triggered
      ? reason(ReasonCode.RefIncomeMismatch, {
          declaredMonthlyIncome: formatAmount(facts.declared),
          verifiedMonthlyIncome: formatAmount(facts.verified),
          variance: incomeVariance,
          maxVariance,
        })
      : null,
  };
}

function thinFileTrigger(facts: Facts): CheckOutcome {
  const { bureau } = facts;
  if (bureau === null) {
    return { rule: rule(RuleId.ThinFile, 'trigger', 'not_evaluated', null, null), reason: null };
  }
  const triggered = bureau.fileDepth === 'thin';
  return {
    rule: rule(RuleId.ThinFile, 'trigger', ruleOutcome(true, triggered, 'warn'), bureau.fileDepth, null),
    reason: triggered ? reason(ReasonCode.RefThinFile, { tradeLines: bureau.tradeLines }) : null,
  };
}

function aboveAutoLimitTrigger(facts: Facts, product: DecisionProduct): CheckOutcome {
  const limit = amountOf(product.autoApprovalLimit);
  const triggered = facts.amount.greaterThan(limit);
  const amount = formatAmount(facts.amount);
  return {
    rule: rule(RuleId.AboveAutoLimit, 'trigger', ruleOutcome(true, triggered, 'warn'), amount, formatAmount(limit)),
    reason: triggered ? reason(ReasonCode.RefAboveAutoLimit, { amount, limit: formatAmount(limit) }) : null,
  };
}

function referBandTrigger(ruleSet: RuleSetDefinition, score: number | null): CheckOutcome {
  const threshold = referBandThreshold(ruleSet);
  if (score === null) {
    return { rule: rule(RuleId.ReferBand, 'trigger', 'not_evaluated', null, threshold), reason: null };
  }
  const triggered = bandForScore(score, ruleSet.bands) === 'refer';
  return {
    rule: rule(RuleId.ReferBand, 'trigger', ruleOutcome(true, triggered, 'warn'), String(score), threshold),
    reason: triggered
      ? reason(ReasonCode.RefScoreBand, {
          score,
          referMinScore: ruleSet.bands.referMinScore,
          approveMinScore: ruleSet.bands.approveMinScore,
        })
      : null,
  };
}

/** Bureau and KYC/AML availability, then whether the identity was verified. */
function evaluateServiceTriggers(facts: Facts): CheckOutcome[] {
  const { creditBureau, kycAml } = facts.services;
  const bureauCause = creditBureau.status === 'unavailable' ? creditBureau.cause : null;
  const kycCause = kycAml.status === 'unavailable' ? kycAml.cause : null;
  const { kyc } = facts;
  const identityNotVerified = kyc !== null && !kyc.identityVerified;
  return [
    {
      rule: rule(
        RuleId.BureauUnavailable,
        'trigger',
        ruleOutcome(true, bureauCause !== null, 'warn'),
        bureauCause ?? AVAILABLE,
        AVAILABLE,
      ),
      reason: bureauCause ? reason(ReasonCode.RefBureauUnavailable, { cause: bureauCause }) : null,
    },
    {
      rule: rule(
        RuleId.KycAmlUnavailable,
        'trigger',
        ruleOutcome(true, kycCause !== null, 'warn'),
        kycCause ?? AVAILABLE,
        AVAILABLE,
      ),
      reason: kycCause ? reason(ReasonCode.RefKycAmlUnavailable, { cause: kycCause }) : null,
    },
    {
      rule: rule(
        RuleId.IdentityVerified,
        'trigger',
        ruleOutcome(kyc !== null, identityNotVerified, 'warn'),
        flaggedValue(kyc !== null, identityNotVerified, 'not verified', 'verified'),
        IDENTITY_THRESHOLD,
      ),
      reason: identityNotVerified ? reason(ReasonCode.RefIdentityNotVerified, {}) : null,
    },
  ];
}

/** Lower of the requested amount and income times the multiple, rounded down to the step; none below the product minimum. */
function recommend(
  tenorMonths: number,
  amount: MoneyDecimal,
  verified: MoneyDecimal,
  scorecard: ScorecardDefinition,
  product: DecisionProduct,
): RecommendedTermsView {
  const step = toDecimal(scorecard.recommendedAmount.roundDownTo);
  if (!step.greaterThan(0)) {
    throw new RangeError('Scorecard roundDownTo must be above zero');
  }
  const supported = verified.times(toDecimal(scorecard.recommendedAmount.incomeMultiple)).dividedBy(step).floor().times(step);
  const recommended = MoneyDecimal.min(amount, supported);
  if (recommended.lessThan(amountOf(product.minAmount))) {
    return { amount: null, tenorMonths, note: NO_RECOMMENDED_AMOUNT_NOTE };
  }
  return { amount: formatAmount(recommended), tenorMonths, note: null };
}

function finish(parts: {
  outcome: DecisionResult['outcome'];
  score: number | null;
  grade: DecisionResult['grade'];
  evaluation: DecisionEvaluation;
}): DecisionResult {
  return {
    engineVersion: ENGINE_VERSION,
    outcome: parts.outcome,
    score: parts.score,
    grade: parts.grade,
    reasonCodes: parts.evaluation.reasons.map((entry) => entry.code),
    ...parts.evaluation,
  };
}

/** The pieces of a result as the decision record stores them: scalar columns plus the `evaluation` jsonb. */
export function toStoredParts(result: DecisionResult): {
  readonly outcome: DecisionResult['outcome'];
  readonly score: number | null;
  readonly grade: DecisionResult['grade'];
  readonly reasonCodes: DecisionResult['reasonCodes'];
  readonly engineVersion: string;
  readonly evaluation: DecisionEvaluation;
} {
  const { derived, rules, scoreBreakdown, reasons, recommendedTerms } = result;
  return {
    outcome: result.outcome,
    score: result.score,
    grade: result.grade,
    reasonCodes: result.reasonCodes,
    engineVersion: result.engineVersion,
    evaluation: { derived, rules, scoreBreakdown, reasons, recommendedTerms },
  };
}
