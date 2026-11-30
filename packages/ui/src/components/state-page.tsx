import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Button } from '../primitives/button';

export type StateTone = 'destructive' | 'warning' | 'neutral';

const MARK_TONES: Record<StateTone, string> = {
  destructive: 'border-destructive bg-destructive-soft text-destructive-soft-foreground',
  warning: 'border-warning bg-warning-soft text-warning-soft-foreground',
  neutral: 'border-muted-foreground bg-muted text-foreground',
};

export interface StatePageAction {
  readonly href: string;
  readonly label: string;
}

/** The tone mark (52 px, 14 px radius) that opens every full-page state. Decorative: the heading carries the meaning. */
export function StateMark({ tone, glyph }: { readonly tone: StateTone; readonly glyph: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex size-[52px] items-center justify-center rounded-lg border text-[22px] font-extrabold', MARK_TONES[tone])}
    >
      {glyph}
    </span>
  );
}

export interface StatePageProps {
  readonly tone: StateTone;
  readonly glyph: string;
  readonly title: string;
  /** The message block (an alert, or plain text), then the request id, are passed as children. */
  readonly children?: ReactNode;
  /** The actions row; the first is the main one. */
  readonly actions?: ReactNode;
}

/** The one full-page layout for errors, refusals and not-found: mark, heading, message, one way forward. */
export function StatePage({ tone, glyph, title, children, actions }: StatePageProps) {
  return (
    <main className="mx-auto mt-2 flex w-full max-w-[35rem] flex-col gap-4 p-4 sm:mt-12 sm:p-8">
      <StateMark tone={tone} glyph={glyph} />
      <h1 className="font-display text-[1.625rem] font-bold leading-[1.15] sm:text-[2.125rem]">{title}</h1>
      {children}
      {actions ? <div className="mt-1 flex flex-wrap gap-2.5">{actions}</div> : null}
    </main>
  );
}

export function StateLink({ action, variant }: { readonly action: StatePageAction; readonly variant: 'primary' | 'default' }) {
  return (
    <Button asChild variant={variant}>
      <a href={action.href}>
        {action.label.startsWith('Back to') ? (
          <span aria-hidden="true" className="mr-1.5">
            ←
          </span>
        ) : null}
        {action.label}
      </a>
    </Button>
  );
}
