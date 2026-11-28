import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface FactListProps {
  readonly children: ReactNode;
  readonly className?: string;
}

/** A definition list of labelled facts: one column on a phone, two from the small breakpoint up. Fill it with `Fact`. */
export function FactList({ children, className }: FactListProps) {
  return <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2', className)}>{children}</dl>;
}

export interface FactProps {
  readonly label: string;
  readonly children: ReactNode;
}

/** One label and its value inside a `FactList`. */
export function Fact({ label, children }: FactProps) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words font-medium">{children}</dd>
    </div>
  );
}
