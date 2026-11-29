import { CircleAlert, CircleCheck, CircleX, Clock, type LucideIcon } from 'lucide-react';

/**
 * The look shared by every pill: StatusPill (application statuses) and TonePill (other states). Colour never carries
 * the meaning alone: each tone has an icon.
 */
export const PILL_BASE_CLASSES = 'inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-sm font-medium';

export interface PillTone {
  readonly icon: LucideIcon;
  readonly className: string;
}

export const POSITIVE_PILL: PillTone = { icon: CircleCheck, className: 'bg-primary text-primary-foreground' };
export const NEGATIVE_PILL: PillTone = { icon: CircleX, className: 'border border-destructive bg-destructive-soft text-destructive-soft-foreground' };
export const ATTENTION_PILL: PillTone = { icon: CircleAlert, className: 'border border-border bg-info-soft text-info-soft-foreground' };
export const WAITING_PILL: PillTone = { icon: Clock, className: 'bg-secondary text-secondary-foreground' };
/** The ordinary state, for TonePill's `neutral` tone. */
export const NEUTRAL_PILL: PillTone = { icon: CircleCheck, className: 'bg-secondary text-secondary-foreground' };
