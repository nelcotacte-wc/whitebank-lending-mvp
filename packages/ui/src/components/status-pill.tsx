import { APPLICATION_STATUS_LABELS, type ApplicationStatus } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';
import { ATTENTION_PILL, NEGATIVE_PILL, PILL_BASE_CLASSES, POSITIVE_PILL, type PillTone, WAITING_PILL } from './pill-styles';

export interface StatusPillProps {
  readonly status: ApplicationStatus;
  readonly className?: string;
}

/** Colour never carries the meaning alone: every pill has its label and an icon. */
const TONES: Readonly<Record<ApplicationStatus, PillTone>> = {
  DRAFT: WAITING_PILL,
  SUBMITTED: WAITING_PILL,
  AUTO_APPROVED: POSITIVE_PILL,
  AUTO_DECLINED: NEGATIVE_PILL,
  REFERRED: ATTENTION_PILL,
  RECOMMENDED: ATTENTION_PILL,
  APPROVED: POSITIVE_PILL,
  DECLINED: NEGATIVE_PILL,
  OFFER_ACCEPTED: POSITIVE_PILL,
  BOOKING_PENDING_CHECK: ATTENTION_PILL,
  BOOKED: POSITIVE_PILL,
  BOOKING_FAILED: NEGATIVE_PILL,
  DISBURSED: POSITIVE_PILL,
};

/** An application's status in plain staff wording. */
export function StatusPill({ status, className }: StatusPillProps) {
  const { icon: Icon, className: tone } = TONES[status];
  return (
    <span className={cn(PILL_BASE_CLASSES, tone, className)}>
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {APPLICATION_STATUS_LABELS[status]}
    </span>
  );
}
