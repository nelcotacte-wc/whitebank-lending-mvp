import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { SimulatedBadge } from './simulated-badge';

export interface SimulatedNoteProps {
  /** What the badge refers to, for example the provider's name or where the simulated results are. */
  readonly children: ReactNode;
  readonly className?: string;
}

/** The Simulated badge followed by one line of text saying what is simulated. */
export function SimulatedNote({ children, className }: SimulatedNoteProps) {
  return (
    <p className={cn('flex flex-wrap items-center gap-2 text-sm', className)}>
      <SimulatedBadge />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}
