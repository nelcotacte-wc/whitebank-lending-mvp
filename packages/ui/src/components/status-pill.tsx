import { APPLICATION_STATUS_LABELS, type ApplicationStatus } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';
import { ATTENTION_PILL, NEGATIVE_PILL, PILL_BASE_CLASSES, POSITIVE_PILL, type PillTone, WAITING_PILL } from './pill-styles';

export interface StatusPillProps {
  readonly status: ApplicationStatus;
  readonly className?: string;
}

/** The four tones of a status (console-ux): ok, warn, bad and neutral. Never the button colours. */
export type StatusTone = 'ok' | 'warn' | 'bad' | 'neutral';

const TONE_STYLES: Readonly<Record<StatusTone, PillTone>> = {
  ok: POSITIVE_PILL,
  warn: ATTENTION_PILL,
  bad: NEGATIVE_PILL,
  neutral: WAITING_PILL,
};

/** The tone of every status in the closed set, so a status added to core fails typecheck here until it has one. */
export const STATUS_TONES: Readonly<Record<ApplicationStatus, StatusTone>> = {
  DRAFT: 'neutral',
  SUBMITTED: 'neutral',
  AUTO_APPROVED: 'ok',
  AUTO_DECLINED: 'bad',
  REFERRED: 'warn',
  RECOMMENDED: 'warn',
  APPROVED: 'ok',
  DECLINED: 'bad',
  OFFER_ACCEPTED: 'ok',
  BOOKING_PENDING_CHECK: 'warn',
  BOOKED: 'ok',
  BOOKING_FAILED: 'bad',
  DISBURSED: 'ok',
};

/** An application's status in plain staff wording. Colour never carries the meaning alone: every pill has a dot, an icon and its label. */
export function StatusPill({ status, className }: StatusPillProps) {
  const tone = STATUS_TONES[status];
  const { icon: Icon, className: toneClass, dotClassName } = TONE_STYLES[tone];
  return (
    <span data-tone={tone} className={cn(PILL_BASE_CLASSES, toneClass, className)}>
      <span aria-hidden="true" className={cn('size-1.75 shrink-0 rounded-full', dotClassName)} />
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {APPLICATION_STATUS_LABELS[status]}
    </span>
  );
}
