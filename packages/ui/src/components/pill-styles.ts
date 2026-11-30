import { CircleAlert, CircleCheck, CircleX, Clock, type LucideIcon } from 'lucide-react';

/**
 * The look shared by every pill: StatusPill (application statuses) and TonePill (other states). Colour never carries
 * the meaning alone: each tone has a dot, an icon and the pill's words. Pills never use the button colours
 * (console-ux "Status pills show a tone, a dot or icon and a label").
 */
export const PILL_BASE_CLASSES = 'inline-flex items-center h-6.5 gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[0.781rem] font-bold';

export interface PillTone {
  readonly icon: LucideIcon;
  /** The pill's soft fill and its text. */
  readonly className: string;
  /** The dot's solid fill, kept in its own class list so no text colour is paired with it. */
  readonly dotClassName: string;
}

/** ok: a good outcome (Approved, Booked, Disbursed). */
export const POSITIVE_PILL: PillTone = { icon: CircleCheck, className: 'bg-success-soft text-success-soft-foreground', dotClassName: 'bg-success' };
/** bad: a refusal or a failure (Declined, Booking failed). */
export const NEGATIVE_PILL: PillTone = { icon: CircleX, className: 'bg-destructive-soft text-destructive-soft-foreground', dotClassName: 'bg-destructive' };
/** warn: needs a person's look (Referred, Recommended, Booking pending check, a non-normal simulated mode). */
export const ATTENTION_PILL: PillTone = { icon: CircleAlert, className: 'bg-warning-soft text-warning-soft-foreground', dotClassName: 'bg-warning' };
/** neutral: not started yet (Draft, Submitted). */
export const WAITING_PILL: PillTone = { icon: Clock, className: 'bg-muted text-muted-foreground', dotClassName: 'bg-muted-foreground' };
/** The ordinary state, for TonePill's `neutral` tone. */
export const NEUTRAL_PILL: PillTone = { icon: CircleCheck, className: 'bg-muted text-muted-foreground', dotClassName: 'bg-muted-foreground' };
