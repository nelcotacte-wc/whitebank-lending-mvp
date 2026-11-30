import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface DataTableColumn<Row> {
  readonly key: string;
  readonly label: string;
  /** The cell's content. A link or a pill is fine. */
  readonly render: (row: Row) => ReactNode;
  /** The reference column: drawn in mono and never wrapped, and in the card it sits top left. Use it on the first column only. */
  readonly reference?: boolean;
  /** The column's width in the table, as a CSS length ("112px"). Columns without one share the rest. */
  readonly width?: string;
  /** A floor for `width` as a CSS length ("7.5rem"), so a percentage cannot squeeze the column below its content. */
  readonly minWidth?: string;
  /** Sizes the column to its content and never wraps it (a pill, a grade): the column takes its minimum content width. */
  readonly compact?: boolean;
}

export interface DataTableProps<Row> {
  readonly columns: readonly DataTableColumn<Row>[];
  readonly rows: readonly Row[];
  /** The accessible name of the table and of the card list, for example "Cases, newest first". */
  readonly caption: string;
  readonly rowKey: (row: Row) => string;
  /** Replaces the default card (every column, one line each, label first) below 1024 px. */
  readonly renderCard?: (row: Row) => ReactNode;
  readonly className?: string;
}

const REFERENCE_CLASS = 'whitespace-nowrap font-mono text-[0.844rem] font-semibold';

const COMPACT_CLASS = 'w-px whitespace-nowrap';

function columnWidth<Row>(column: DataTableColumn<Row>) {
  if (!column.width) return undefined;
  return { width: column.minWidth ? `max(${column.width}, ${column.minWidth})` : column.width };
}

/** A table from 1024 px up and a list of cards per row below it, with the same fields in both. */
export function DataTable<Row>({ columns, rows, caption, rowKey, renderCard, className }: DataTableProps<Row>) {
  const reference = columns.find((column) => column.reference);
  const others = columns.filter((column) => !column.reference);
  return (
    <>
      <div className={cn('overflow-hidden lg:rounded-lg lg:border lg:border-border lg:bg-card lg:shadow-card', className)}>
        <table className="hidden w-full border-collapse text-left text-[0.906rem] tabular-nums lg:table">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-border bg-background text-xs font-bold uppercase tracking-wide text-muted-foreground">
              {columns.map((column) => (
                <th key={column.key} scope="col" style={columnWidth(column)} className={cn('px-3 py-3 font-bold xl:px-5', column.compact && COMPACT_CLASS)}>{column.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className="h-16 border-t border-secondary align-middle first:border-t-0 hover:bg-accent-soft">
                {columns.map((column) => (
                  <td key={column.key} className={cn('px-3 py-3 align-middle xl:px-5', column.compact && COMPACT_CLASS, column.reference && REFERENCE_CLASS)}>
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul aria-label={caption} role="list" className={cn('flex flex-col gap-2.5 tabular-nums lg:hidden', className)}>
        {rows.map((row) => (
          <li key={rowKey(row)} className="relative flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3.5 text-card-foreground">
            {renderCard ? (
              renderCard(row)
            ) : (
              <>
                {reference ? <div className={cn('inline-flex min-h-touch items-center self-start', REFERENCE_CLASS)}>{reference.render(row)}</div> : null}
                {others.map((column) => (
                  <div key={column.key} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">{column.label}</span>
                    <span className="min-w-0 break-words">{column.render(row)}</span>
                  </div>
                ))}
              </>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
