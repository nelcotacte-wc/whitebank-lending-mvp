import { Badge } from '../primitives/badge';

export interface SyntheticBadgeProps {
  readonly className?: string;
}

/** Marks a value that is synthetic data, for example a settlement account number. Show it beside the value. */
export function SyntheticBadge({ className }: SyntheticBadgeProps) {
  return (
    <Badge variant="outline" className={className}>
      Synthetic
    </Badge>
  );
}
