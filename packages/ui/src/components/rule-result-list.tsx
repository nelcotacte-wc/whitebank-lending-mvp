import {
  formatPercent,
  formatPesos,
  isDecimalString,
  RuleId,
  type RuleKind,
  type RuleResult,
  type RuleResultView,
} from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';

export interface RuleResultListProps {
  readonly rules: readonly RuleResultView[];
  readonly className?: string;
}

/** The glyph is decoration (aria-hidden); the result word beside it is the signal. */
const RESULTS: Readonly<Record<RuleResult, { readonly label: string; readonly glyph: string; readonly className: string }>> = {
  pass: { label: 'Pass', glyph: '✓', className: 'bg-success-soft text-success-soft-foreground' },
  fail: { label: 'Fail', glyph: '✕', className: 'bg-destructive-soft text-destructive-soft-foreground' },
  warn: { label: 'Warning', glyph: '!', className: 'bg-warning-soft text-warning-soft-foreground' },
  not_evaluated: { label: 'Not evaluated', glyph: '–', className: 'bg-muted text-muted-foreground' },
};

const KINDS: Readonly<Record<RuleKind, string>> = {
  knockout: 'Knockout',
  trigger: 'Referral trigger',
  band: 'Score band',
};

/** Staff wording for every rule id, so a rule added to the engine fails typecheck here until it has a label. */
const RULE_LABELS: Readonly<Record<RuleId, string>> = {
  age: 'Applicant age',
  sanctions: 'Sanctions screening',
  existing_default: 'Existing default',
  dti: 'Debt-to-income',
  income_mismatch: 'Declared and verified income',
  thin_file: 'Bureau file depth',
  above_auto_limit: 'Auto-approval limit',
  refer_band: 'Referral band (score)',
  decline_band: 'Decline band (score)',
  identity_verified: 'Identity verification',
  bureau_unavailable: 'Credit bureau available',
  kyc_aml_unavailable: 'KYC/AML screening available',
};

/** Ratio-valued rules show as percentages and the amount limit as pesos; everything else is shown as stored. */
function formatRuleValue(id: RuleId, value: string): string {
  if (!isDecimalString(value)) {
    return value;
  }
  if (id === RuleId.Dti || id === RuleId.IncomeMismatch) {
    return formatPercent(value);
  }
  if (id === RuleId.AboveAutoLimit) {
    return formatPesos(value);
  }
  return value;
}

/** Fail first, then Warning, then Pass, so the rules that need attention come first. */
const RESULT_ORDER: Readonly<Record<RuleResult, number>> = { fail: 0, warn: 1, pass: 2, not_evaluated: 3 };

/** The rules in result order. Rules with the same result keep the order they came in (the sort is stable). */
function inResultOrder(rules: readonly RuleResultView[]): readonly RuleResultView[] {
  return [...rules].sort((a, b) => RESULT_ORDER[a.result] - RESULT_ORDER[b.result]);
}

/** Every rule that was run, failing and warning ones first, with its result and the value it was checked against. */
export function RuleResultList({ rules, className }: RuleResultListProps) {
  if (rules.length === 0) {
    return <p className={cn('text-sm text-muted-foreground', className)}>No rules were recorded for this decision.</p>;
  }
  return (
    <ul className={cn('flex flex-col', className)}>
      {inResultOrder(rules).map((rule) => {
        const { label, glyph, className: tone } = RESULTS[rule.result];
        return (
          <li key={rule.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border py-2.5 first:border-t-0 first:pt-0">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="break-words text-[14.5px] font-bold">{RULE_LABELS[rule.id]}</span>
              <p className="break-words text-[13px] text-muted-foreground">
                {KINDS[rule.kind]}
                {rule.value !== null ? ` · Value ${formatRuleValue(rule.id, rule.value)}` : ''}
                {rule.threshold !== null ? ` · Limit ${formatRuleValue(rule.id, rule.threshold)}` : ''}
              </p>
            </div>
            <span className={cn('inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12.5px] font-bold', tone)}>
              <span aria-hidden="true" className="font-extrabold">
                {glyph}
              </span>
              {label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
