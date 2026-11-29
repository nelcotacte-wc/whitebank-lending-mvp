import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface EmptyStateProps {
  /** The text that says what is empty and what to do next. It is announced politely when it appears. */
  readonly children: ReactNode;
  readonly className?: string;
}

/** The empty presentation for lists of cases and schedule lines: a dashed card with a polite status message. */
export function EmptyState({ children, className }: EmptyStateProps) {
  return (
    <p
      role="status"
      className={cn('break-words rounded-lg border border-dashed border-border bg-card p-4 text-sm text-card-foreground sm:p-6', className)}
    >
      {children}
    </p>
  );
}
