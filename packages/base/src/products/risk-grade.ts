/** Risk grades from the scorecard (mvp-definition §3). Persisted as these letters. */
export const RiskGrade = { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' } as const;
export type RiskGrade = (typeof RiskGrade)[keyof typeof RiskGrade];

export const RISK_GRADES: readonly RiskGrade[] = Object.values(RiskGrade);
