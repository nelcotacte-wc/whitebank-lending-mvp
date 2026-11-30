import { type AdminCreditPolicyView, type DecisionGrade, formatPercent, isDecimalString } from '@whitebank-lending-mvp/core/api';

/** A percent kept as the API's decimal string with its trailing zeros dropped: "1.2000" reads "1.2%", "2.0000" reads "2%". No arithmetic. */
export function percentText(value: string): string {
  if (!isDecimalString(value)) {
    return value;
  }
  const trimmed = value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
  return `${trimmed}%`;
}

/** A monthly rate always shows one decimal at least: "1.2000" reads "1.2%", "2.0000" reads "2.0%". Display only. */
export function rateText(value: string): string {
  const text = percentText(value);
  return isDecimalString(value) && !text.includes('.') ? `${text.slice(0, -1)}.0%` : text;
}

const MINUS = '−';

/** Points signed, with a real minus sign for a negative value: 10 reads "+10", -35 reads "−35", 0 reads "0". The data value is untouched. */
export function pointsText(points: number): string {
  if (points < 0) {
    return `${MINUS}${String(points).slice(1)}`;
  }
  return points > 0 ? `+${points}` : String(points);
}

/** A ratio kept as the API's decimal string, shown as a percent ("0.25" reads "25%"). Anything that is not a decimal stays as it is. */
export function ratioText(value: string): string {
  return isDecimalString(value) ? formatPercent(value) : value;
}

type Line = AdminCreditPolicyView['scorecard']['factors'][number]['points'][number];

/** A scorecard condition built from its ratio bound ("Ratio below 25%", "45% or above"); the plain label when there is no usable bound. */
export function conditionText(line: Line): string {
  if (line.bound === null || !isDecimalString(line.bound.value)) {
    return line.label;
  }
  const percent = formatPercent(line.bound.value);
  return line.bound.kind === 'below' ? `Ratio below ${percent}` : `${percent} or above`;
}

/** Narrows the API's grade text to a grade the shared badge can draw. */
export function isGrade(value: string): value is DecisionGrade {
  return value === 'A' || value === 'B' || value === 'C' || value === 'D' || value === 'E';
}
