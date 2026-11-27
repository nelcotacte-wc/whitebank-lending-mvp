import type { CreditBureauReport } from '@whitebank-lending-mvp/contracts';
import {
  type DecisionGrade,
  EMPLOYMENT_TYPE_LABELS,
  formatPercent,
  type MoneyDecimal,
  type ScoreBreakdownView,
  type ScoreLineView,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import type { RuleSetDefinition } from '../../rule-sets/rule-set-definition';
import type { ScorecardDefinition } from '../../scorecards/scorecard-definition';

/** Decimal places kept for ratios stored as strings. The comparisons themselves use the exact value. */
export const RATIO_PLACES = 8;

export type ScoreBand = 'decline' | 'refer' | 'approve';

/** The band of a score: below referMinScore declines, below approveMinScore refers, otherwise approves. */
export function bandForScore(score: number, bands: RuleSetDefinition['bands']): ScoreBand {
  if (score < bands.referMinScore) return 'decline';
  if (score < bands.approveMinScore) return 'refer';
  return 'approve';
}

/** The grade of a score: the highest grade whose cut-off the score reaches. */
export function gradeForScore(score: number, grades: RuleSetDefinition['grades']): DecisionGrade {
  const byCutOffDescending = [...grades].sort((a, b) => b.minScore - a.minScore);
  const match = byCutOffDescending.find((entry) => score >= entry.minScore);
  if (!match) {
    throw new RangeError('Rule set has no grade for this score');
  }
  return match.grade;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

const FILE_DEPTH_DETAIL = { full: 'Full file', thin: 'Thin file', none: 'No file' } as const;

/** Points for each characteristic (design D4) and their total. `dti` is the exact ratio. */
export function scoreApplication(
  scorecard: ScorecardDefinition,
  bureau: CreditBureauReport,
  dti: MoneyDecimal,
  employmentType: 'employed' | 'self_employed',
): ScoreBreakdownView {
  const { creditHistory } = scorecard;
  const countedYears = Math.min(bureau.creditHistoryYears, creditHistory.maxYears);
  const capped = bureau.creditHistoryYears > creditHistory.maxYears;
  const dtiBand = scorecard.debtToIncome.find((band) => band.below === null || dti.lessThan(toDecimal(band.below)));
  if (!dtiBand) {
    throw new RangeError('Scorecard has no debt-to-income band for this ratio');
  }

  const lines: ScoreLineView[] = [
    { key: 'base', label: 'Base points', detail: null, points: scorecard.basePoints },
    {
      key: 'credit_history',
      label: 'Credit history',
      detail: `${plural(countedYears, 'year', 'years')}${capped ? ` (capped at ${creditHistory.maxYears})` : ''}`,
      points: countedYears * creditHistory.pointsPerYear,
    },
    {
      key: 'file_depth',
      label: 'Bureau file',
      detail: FILE_DEPTH_DETAIL[bureau.fileDepth],
      points: scorecard.fileDepth[bureau.fileDepth],
    },
    {
      key: 'debt_to_income',
      label: 'Debt-to-income',
      detail: formatPercent(dti.toFixed(RATIO_PLACES)),
      points: dtiBand.points,
    },
    {
      key: 'employment',
      label: 'Employment',
      detail: EMPLOYMENT_TYPE_LABELS[employmentType],
      points: scorecard.employment[employmentType],
    },
    {
      key: 'recent_missed_payment',
      label: 'Recent missed payment',
      detail: bureau.recentMissedPayment ? 'Recent missed payment' : 'None',
      points: bureau.recentMissedPayment ? scorecard.recentMissedPayment.yes : scorecard.recentMissedPayment.no,
    },
  ];
  return { lines, total: lines.reduce((sum, line) => sum + line.points, 0) };
}
