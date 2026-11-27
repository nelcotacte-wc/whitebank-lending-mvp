import {
  formatPercent,
  formatPesos,
  isDecimalString,
  RuleId,
  type RuleKind,
  type RuleResult,
  type RuleResultView,
} from '@whitebank-lending-mvp/core/api';
import { CircleAlert, CircleCheck, CircleMinus, CircleX, type LucideIcon } from 'lucide-react';
import { cn } from '../lib/cn';

export interface RuleResultListProps {
  readonly rules: readonly RuleResultView[];
  readonly className?: string;
}

const RESULTS: Readonly<Record<RuleResult, { readonly label: string; readonly icon: LucideIcon; readonly className: string }>> = {
  pass: { label: 'Pass', icon: CircleCheck, className: 'bg-secondary text-secondary-foreground' },
  fail: { label: 'Fail', icon: CircleX, className: 'border border-destructive bg-destructive-soft text-destructive-soft-foreground' },
  warn: { label: 'Warning', icon: CircleAlert, className: 'border border-border bg-info-soft text-info-soft-foreground' },
  not_evaluated: { label: 'Not evaluated', icon: CircleMinus, className: 'border border-border text-muted-foreground' },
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

/** Every rule that was run, with its result and the value it was checked against. */
export function RuleResultList({ rules, className }: RuleResultListProps) {
  if (rules.length === 0) {
    return <p className={cn('text-sm text-muted-foreground', className)}>No rules were recorded for this decision.</p>;
  }
  return (
    <ul className={cn('flex flex-col gap-2', className)}>
      {rules.map((rule) => {
        const { label, icon: Icon, className: tone } = RESULTS[rule.result];
        return (
          <li key={rule.id} className="flex flex-col gap-1 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words text-sm font-medium">{RULE_LABELS[rule.id]}</span>
              <span className={cn('inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-sm font-medium', tone)}>
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {label}
              </span>
            </div>
            <p className="break-words text-sm text-muted-foreground">
              {KINDS[rule.kind]}
              {rule.value !== null ? ` · Value ${formatRuleValue(rule.id, rule.value)}` : ''}
              {rule.threshold !== null ? ` · Limit ${formatRuleValue(rule.id, rule.threshold)}` : ''}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
