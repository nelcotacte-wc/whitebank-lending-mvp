import type {
  AdminCreditPolicyView,
  CreditPolicyKnockoutView,
  CreditPolicyReferralTriggerView,
  CreditPolicyScorecardFactorView,
} from '@whitebank-lending-mvp/core';
import type { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import type { LoanProduct } from '../products/loan-product.entity';
import type { RuleSetDefinition } from '../rule-sets/rule-set-definition';
import type { ScorecardDefinition } from '../scorecards/scorecard-definition';

// Typed projections of what is in force (AIM-35, design D3). Every field of the response is named here, and the
// descriptions are fixed strings in code, built only from numbers and decimal strings of the stored version.
// A key added to a stored definition later does not reach the page unless it is named here.

function knockoutsOf(definition: RuleSetDefinition): CreditPolicyKnockoutView[] {
  const views: CreditPolicyKnockoutView[] = [];
  for (const rule of definition.knockouts) {
    switch (rule.id) {
      case 'age':
        views.push({ description: `Applicant age is outside ${rule.minAge} to ${rule.maxAge} years` });
        break;
      case 'sanctions':
        views.push({ description: 'The applicant matches a sanctions list' });
        break;
      case 'existing_default':
        views.push({ description: 'The applicant has an existing default' });
        break;
    }
  }
  return views;
}

function referralTriggersOf(definition: RuleSetDefinition): CreditPolicyReferralTriggerView[] {
  const views: CreditPolicyReferralTriggerView[] = [];
  for (const trigger of definition.referralTriggers) {
    switch (trigger.id) {
      case 'dti':
        views.push({ description: 'Debt-to-income ratio is above the limit', threshold: trigger.maxRatio });
        break;
      case 'income_mismatch':
        views.push({ description: 'Stated and verified income differ by more than the allowed share', threshold: trigger.maxVariance });
        break;
      case 'thin_file':
        views.push({ description: 'The credit file is thin', threshold: null });
        break;
      case 'above_auto_limit':
        views.push({ description: 'The amount is above the auto-approval limit', threshold: null });
        break;
      case 'refer_band':
        views.push({ description: 'The score is in the refer band', threshold: null });
        break;
    }
  }
  return views;
}

function factorsOf(card: ScorecardDefinition): CreditPolicyScorecardFactorView[] {
  const dti = card.debtToIncome.map((band, index) => {
    const previous = card.debtToIncome[index - 1]?.below ?? null;
    if (band.below !== null) {
      return { label: `Ratio below ${band.below}`, bound: { kind: 'below' as const, value: band.below }, points: band.points };
    }
    const from = previous ?? '0';
    return { label: `Ratio ${from} or above`, bound: { kind: 'from' as const, value: from }, points: band.points };
  });
  return [
    {
      label: 'Credit history',
      points: [{ label: `Each full year, up to ${card.creditHistory.maxYears} years`, bound: null, points: card.creditHistory.pointsPerYear }],
    },
    {
      label: 'Credit file',
      points: [
        { label: 'Full file', bound: null, points: card.fileDepth.full },
        { label: 'Thin file', bound: null, points: card.fileDepth.thin },
        { label: 'No file', bound: null, points: card.fileDepth.none },
      ],
    },
    { label: 'Debt-to-income ratio', points: dti },
    {
      label: 'Employment',
      points: [
        { label: 'Employed', bound: null, points: card.employment.employed },
        { label: 'Self-employed', bound: null, points: card.employment.self_employed },
      ],
    },
    {
      label: 'Recent missed payment',
      points: [
        { label: 'Yes', bound: null, points: card.recentMissedPayment.yes },
        { label: 'No', bound: null, points: card.recentMissedPayment.no },
      ],
    },
  ];
}

export interface CreditPolicySource {
  readonly product: LoanProduct;
  readonly gradeRates: readonly LoanProductGradeRate[];
  readonly ruleSet: { readonly version: string; readonly definition: RuleSetDefinition };
  readonly scorecard: { readonly version: string; readonly definition: ScorecardDefinition };
}

export function toAdminCreditPolicyView({ product, gradeRates, ruleSet, scorecard }: CreditPolicySource): AdminCreditPolicyView {
  const rules = ruleSet.definition;
  const card = scorecard.definition;
  return {
    product: {
      code: product.code,
      name: `${product.name} v${product.version}`,
      version: product.version,
      minAmount: product.minAmount.toFixed(2),
      maxAmount: product.maxAmount.toFixed(2),
      autoApprovalLimit: product.autoApprovalLimit.toFixed(2),
      minTenorMonths: product.minTenorMonths,
      maxTenorMonths: product.maxTenorMonths,
      processingFeeRate: product.processingFeeRate.toFixed(4),
      gradeRates: [...gradeRates]
        .sort((a, b) => a.grade.localeCompare(b.grade))
        .map((rate) => ({ grade: rate.grade, monthlyRate: rate.monthlyAddOnRate.toFixed(4) })),
    },
    ruleSet: {
      name: `Rule set ${ruleSet.version}`,
      version: ruleSet.version,
      knockouts: knockoutsOf(rules),
      referralTriggers: referralTriggersOf(rules),
      bands: { approveFromScore: rules.bands.approveMinScore, referFromScore: rules.bands.referMinScore },
      gradeMinimumScores: rules.grades.map((band) => ({ grade: band.grade, minScore: band.minScore })),
    },
    scorecard: {
      name: `Scorecard ${scorecard.version}`,
      version: scorecard.version,
      basePoints: card.basePoints,
      factors: factorsOf(card),
      recommendedAmount: { incomeMultiple: card.recommendedAmount.incomeMultiple, roundDownTo: card.recommendedAmount.roundDownTo },
    },
  };
}
