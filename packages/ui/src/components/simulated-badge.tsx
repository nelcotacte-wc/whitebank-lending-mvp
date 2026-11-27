import { Badge } from '../primitives/badge';

export interface SimulatedBadgeProps {
  readonly className?: string;
}

/** Marks a result that came from a simulated service. Show it beside the service's name. */
export function SimulatedBadge({ className }: SimulatedBadgeProps) {
  return (
    <Badge variant="outline" className={className}>
      Simulated
    </Badge>
  );
}
