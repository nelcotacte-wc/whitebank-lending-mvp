import type { DecisionReasonView } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';

export interface ReasonListProps {
  readonly reasons: readonly DecisionReasonView[];
  readonly className?: string;
}

/** The staff wording of each decline or referral reason, with its code. An approval has none. */
export function ReasonList({ reasons, className }: ReasonListProps) {
  if (reasons.length === 0) {
    return <p className={cn('text-sm text-muted-foreground', className)}>No reasons: nothing triggered a referral or a decline.</p>;
  }
  return (
    <ul className={cn('flex flex-col gap-2', className)}>
      {reasons.map((reason) => (
        <li key={reason.code} className="flex flex-col gap-1 rounded-md border border-border p-3">
          <span className="break-words text-sm">{reason.text}</span>
          <code className="inline-flex self-start break-all rounded-sm bg-muted px-1.5 py-0.5 text-sm text-muted-foreground">{reason.code}</code>
        </li>
      ))}
    </ul>
  );
}
