import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';
import { ATTENTION_PILL, NEUTRAL_PILL, PILL_BASE_CLASSES, POSITIVE_PILL } from './pill-styles';

export interface TonePillProps extends Omit<ComponentProps<'span'>, 'data-tone'> {
  /** `attention` is the tone StatusPill gives states that need a look; `neutral` is for the ordinary state; `positive` is for a good state (Active). */
  readonly tone: 'neutral' | 'attention' | 'positive';
}

const TONES = { neutral: NEUTRAL_PILL, attention: ATTENTION_PILL, positive: POSITIVE_PILL } as const;

/**
 * A short state label with a dot and an icon, for states that are not application statuses (StatusPill is typed for
 * those). The words carry the meaning and the dot and icon back them up; colour never carries it alone. The tone is on
 * the element as `data-tone`, so a test or a style can tell the tones apart.
 */
export function TonePill({ tone, className, children, ...props }: TonePillProps) {
  const { icon: Icon, className: toneClasses, dotClassName } = TONES[tone];
  return (
    <span className={cn(PILL_BASE_CLASSES, toneClasses, className)} {...props} data-tone={tone}>
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', dotClassName)} />
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {children}
    </span>
  );
}
