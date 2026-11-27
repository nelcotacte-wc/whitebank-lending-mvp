import { APPLICATION_STATUS_LABELS, type ApplicationStatus } from '@whitebank-lending-mvp/core/api';
import { CircleAlert, CircleCheck, CircleX, Clock, type LucideIcon } from 'lucide-react';
import { cn } from '../lib/cn';

export interface StatusPillProps {
  readonly status: ApplicationStatus;
  readonly className?: string;
}

interface Tone {
  readonly icon: LucideIcon;
  readonly className: string;
}

const POSITIVE: Tone = { icon: CircleCheck, className: 'bg-primary text-primary-foreground' };
const NEGATIVE: Tone = { icon: CircleX, className: 'border border-destructive bg-destructive-soft text-destructive-soft-foreground' };
const ATTENTION: Tone = { icon: CircleAlert, className: 'border border-border bg-info-soft text-info-soft-foreground' };
const WAITING: Tone = { icon: Clock, className: 'bg-secondary text-secondary-foreground' };

/** Colour never carries the meaning alone: every pill has its label and an icon. */
const TONES: Readonly<Record<ApplicationStatus, Tone>> = {
  DRAFT: WAITING,
  SUBMITTED: WAITING,
  AUTO_APPROVED: POSITIVE,
  AUTO_DECLINED: NEGATIVE,
  REFERRED: ATTENTION,
  RECOMMENDED: ATTENTION,
  APPROVED: POSITIVE,
  DECLINED: NEGATIVE,
  OFFER_ACCEPTED: POSITIVE,
  BOOKING_PENDING_CHECK: ATTENTION,
  BOOKED: POSITIVE,
  BOOKING_FAILED: NEGATIVE,
  DISBURSED: POSITIVE,
};

/** An application's status in plain staff wording. */
export function StatusPill({ status, className }: StatusPillProps) {
  const { icon: Icon, className: tone } = TONES[status];
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-sm font-medium', tone, className)}>
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {APPLICATION_STATUS_LABELS[status]}
    </span>
  );
}
