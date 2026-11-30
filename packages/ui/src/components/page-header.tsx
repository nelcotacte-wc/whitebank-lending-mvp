import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface PageHeaderProps {
  /** Who is looking, for example "Loan officer · Paolo Tan". */
  readonly contextLine: string;
  /** The page's level-one heading. */
  readonly title: string;
  /** A small non-interactive label drawn inline right after the heading, for example "Read only". */
  readonly titleAccessory?: ReactNode;
  /** At most one primary action (a gold button or link), drawn on the right of the same row. */
  readonly action?: ReactNode;
  /** An optional way back, drawn above the context line. */
  readonly back?: ReactNode;
  readonly className?: string;
}

/** The header every console page opens with: context line, heading and one action on a row that wraps at phone width. */
export function PageHeader({ contextLine, title, titleAccessory, action, back, className }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-col gap-2', className)}>
      {back ?? null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-sm font-semibold text-muted-foreground">{contextLine}</p>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="break-words font-display text-[1.625rem] font-bold leading-[1.15] sm:text-[2.125rem]">{title}</h1>
            {titleAccessory ?? null}
          </div>
        </div>
        {action ?? null}
      </div>
    </header>
  );
}
