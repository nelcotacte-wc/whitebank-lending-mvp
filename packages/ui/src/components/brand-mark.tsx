import { cn } from '../lib/cn';

export interface BrandMarkProps {
  /** Size classes for the square (for example "size-8 text-base"). */
  readonly className?: string;
}

/** The gold "W" beside the WhiteBank name. Decorative: the name next to it is the accessible text. */
export function BrandMark({ className }: BrandMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex flex-none items-center justify-center rounded-sm bg-accent font-display font-bold text-accent-foreground', className)}
    >
      W
    </span>
  );
}
