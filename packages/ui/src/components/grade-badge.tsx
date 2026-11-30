import type { DecisionGrade } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';

export interface GradeBadgeProps {
  readonly grade: DecisionGrade;
  readonly className?: string;
}

/** Tone by grade. The letter is the signal; the tone only helps a reader who can see it. */
const GRADE_TONES: Readonly<Record<DecisionGrade, string>> = {
  A: 'bg-success-soft text-success-soft-foreground',
  B: 'bg-success-soft text-success-soft-foreground',
  C: 'bg-warning-soft text-warning-soft-foreground',
  D: 'bg-destructive-soft text-destructive-soft-foreground',
  E: 'bg-destructive-soft text-destructive-soft-foreground',
};

/**
 * A risk grade A to E as a small badge named "Grade C". Use it only where the grade is its own labelled value, for
 * example the decision summary. A grade inside a sentence ("Score 612, grade C") stays plain text.
 */
export function GradeBadge({ grade, className }: GradeBadgeProps) {
  return (
    <span
      role="img"
      aria-label={`Grade ${grade}`}
      data-grade={grade}
      className={cn('inline-flex h-6.5 w-7 items-center justify-center rounded-md px-1.5 text-[0.813rem] font-extrabold', GRADE_TONES[grade], className)}
    >
      <span aria-hidden="true">{grade}</span>
    </span>
  );
}
