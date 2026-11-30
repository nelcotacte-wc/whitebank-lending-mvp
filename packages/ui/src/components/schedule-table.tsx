import type { OfferScheduleLineView } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';
import { EmptyState } from './empty-state';
import { formatCalendarDate } from './format-date';
import { Money } from './money';
import { SimulatedNote } from './simulated-note';

export interface ScheduleTableProps {
  /** Every line of the repayment schedule as the simulated core banking service returned it. Amounts are decimal strings. */
  readonly lines: readonly OfferScheduleLineView[];
  /** Who produced the schedule, for example "Simulated core banking". It sits beside the Simulated badge. */
  readonly provider: string;
  /** Names the schedule for screen readers, for example "Repayment schedule, 24 instalments". */
  readonly caption?: string;
  readonly className?: string;
}

const DEFAULT_CAPTION = 'Repayment schedule';
const EMPTY_TEXT = 'No instalments were returned by the simulated core banking service.';

/**
 * The repayment schedule, every line's due date, instalment, principal part and interest part, read from what the
 * simulated core banking service returned (nothing is computed here). It is a list of cards on a phone and a table from
 * once its own container is 448 px wide (a container query, so a narrow column beside a rail still gets cards), so no line needs horizontal scrolling at 360 px. Every line stays in the page: a long schedule scrolls
 * inside a named region that a keyboard can reach, and the table's header row stays in view while it does.
 */
export function ScheduleTable({ lines, provider, caption = DEFAULT_CAPTION, className }: ScheduleTableProps) {
  if (lines.length === 0) {
    return (
      <div className={cn('flex min-w-0 flex-col gap-3', className)}>
        <SimulatedNote>{provider}</SimulatedNote>
        <EmptyState>{EMPTY_TEXT}</EmptyState>
      </div>
    );
  }
  return (
    <div className={cn('@container flex min-w-0 flex-col gap-3', className)}>
      <SimulatedNote>{provider}</SimulatedNote>

      <div
        role="region"
        tabIndex={0}
        aria-label="Schedule lines"
        className="max-h-96 overflow-y-auto rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <table className="hidden w-full border-collapse text-left text-sm @md:table">
          <caption className="sr-only">{caption}</caption>
          {/* Each header cell carries the card fill: browsers do not paint a sticky thead's own background, so rows
              scrolling underneath would show through. */}
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="bg-card py-2 pl-3 pr-3 font-medium">No.</th>
              <th scope="col" className="bg-card py-2 pr-3 font-medium">Due date</th>
              <th scope="col" className="bg-card py-2 pr-3 text-right font-medium">Instalment</th>
              <th scope="col" className="bg-card py-2 pr-3 text-right font-medium">Principal part</th>
              <th scope="col" className="bg-card py-2 pr-3 text-right font-medium">Interest part</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.instalmentNumber} className="border-b border-border hover:bg-accent-soft">
                <th scope="row" className="py-2 pl-3 pr-3 font-normal tabular-nums">{line.instalmentNumber}</th>
                <td className="py-2 pr-3">{formatCalendarDate(line.dueDate)}</td>
                <td className="py-2 pr-3 text-right"><Money amount={line.instalment} /></td>
                <td className="py-2 pr-3 text-right"><Money amount={line.principalPart} /></td>
                <td className="py-2 pr-3 text-right"><Money amount={line.interestPart} /></td>
              </tr>
            ))}
          </tbody>
        </table>

        <ul aria-label={caption} role="list" className="flex flex-col gap-2 @md:hidden">
          {lines.map((line) => (
            <li key={line.instalmentNumber} className="flex flex-col gap-1 rounded-md border border-border p-3 text-sm">
              <p className="break-words font-medium">
                Instalment {line.instalmentNumber}, due {formatCalendarDate(line.dueDate)}
              </p>
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                <dt className="text-muted-foreground">Instalment</dt>
                <dd className="text-right"><Money amount={line.instalment} /></dd>
                <dt className="text-muted-foreground">Principal part</dt>
                <dd className="text-right"><Money amount={line.principalPart} /></dd>
                <dt className="text-muted-foreground">Interest part</dt>
                <dd className="text-right"><Money amount={line.interestPart} /></dd>
              </dl>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
