import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface PageHeaderProps {
  /** Who is looking, for example "Loan officer · Paolo Tan". */
  readonly contextLine: string;
  /** The page's level-one heading. */
  readonly title: string;
  /**
   * An id for the heading. Set it when a page moves focus to its heading (for example after paging): the heading then
   * takes programmatic focus, and shows a focus ring when it has it.
   */
  readonly titleId?: string;
  /** A small non-interactive label drawn inline right after the heading, for example "Read only". */
  readonly titleAccessory?: ReactNode;
  /** At most one primary action (a gold button or link), drawn on the right of the same row. */
  readonly action?: ReactNode;
  /** An optional way back, drawn above the context line. */
  readonly back?: ReactNode;
  readonly className?: string;
}

/** The header every console page opens with: context line, heading and one action on a row that wraps at phone width. */
export function PageHeader({ contextLine, title, titleId, titleAccessory, action, back, className }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-col gap-2', className)}>
      {back ?? null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-sm font-semibold text-muted-foreground">{contextLine}</p>
          <div className="flex flex-wrap items-center gap-3">
            <h1
              id={titleId}
              tabIndex={titleId === undefined ? undefined : -1}
              className={cn(
                'break-words font-display text-[1.625rem] font-bold leading-[1.15] sm:text-[2.125rem]',
                titleId !== undefined && 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              )}
            >
              {title}
            </h1>
            {titleAccessory ?? null}
          </div>
        </div>
        {action ?? null}
      </div>
    </header>
  );
}
