import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { SimulatedBadge } from './simulated-badge';

export interface CasePanelProps {
  /** The id of the heading; the section is named by it. */
  readonly id: string;
  readonly title: string;
  /** Small text above the title, for example "Next step · Approver". */
  readonly eyebrow?: string;
  /** A status pill shown beside the title. */
  readonly pill?: ReactNode;
  /** Keep the pill right beside the title instead of at the far end of the row. */
  readonly pillInline?: boolean;
  /** What is simulated here; shown with the Simulated badge. */
  readonly simulated?: ReactNode;
  readonly className?: string;
  readonly children?: ReactNode;
}

/**
 * A card for one section of the case page. The heading can take focus from code (a panel moves focus there
 * while a send is pending), so it carries tabIndex -1.
 */
export function CasePanel({ id, title, eyebrow, pill, pillInline, simulated, className, children }: CasePanelProps) {
  return (
    <section
      aria-labelledby={id}
      className={cn('flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-card p-5 text-card-foreground shadow-card tabular-nums', className)}
    >
      <div className="flex flex-col gap-1.5">
        {eyebrow === undefined ? null : <span className="text-[0.78rem] font-bold text-muted-foreground">{eyebrow}</span>}
        <div className={cn('flex flex-wrap items-center gap-2', pillInline !== true && 'justify-between')}>
          <h2 id={id} tabIndex={-1} className="m-0 font-display text-[1.1875rem] font-semibold leading-tight">
            {title}
          </h2>
          {pill}
        </div>
        {simulated === undefined ? null : (
          <p className="flex items-start gap-2 text-[0.84rem] leading-snug text-muted-foreground">
            <SimulatedBadge className="flex-none" />
            <span className="min-w-0 break-words">{simulated}</span>
          </p>
        )}
      </div>
      {children}
    </section>
  );
}
