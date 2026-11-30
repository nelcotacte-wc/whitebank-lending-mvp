import { cva, type VariantProps } from 'class-variance-authority';
import { CircleAlert } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

const DANGER = 'border-destructive bg-destructive-soft text-destructive-soft-foreground';

const SUCCESS = 'border-success bg-success-soft text-success-soft-foreground';
const WARNING = 'border-warning bg-warning-soft text-warning-soft-foreground';

/** The border, fill and text colours of the success, warning and destructive tones, for a notice that is not an `Alert`. */
export const ALERT_TONE_CLASSES = { success: SUCCESS, warning: WARNING, destructive: DANGER } as const;

const alertVariants = cva('w-full rounded-md border px-4 py-3 text-sm break-words', {
  variants: {
    variant: {
      success: SUCCESS,
      warning: WARNING,
      danger: DANGER,
      info: 'border-info bg-info-soft text-info-soft-foreground',
      /** A state worth knowing about that is not a failure (AIM-9); it carries an icon with its words. */
      attention: 'flex items-start gap-2 border-border bg-info-soft text-info-soft-foreground',
      /** Alias of `danger`, kept so existing call sites do not change. */
      destructive: DANGER,
    },
  },
  defaultVariants: { variant: 'info' },
});

export interface AlertProps extends ComponentProps<'div'>, VariantProps<typeof alertVariants> {}

/**
 * Errors are announced at once (role "alert"); success, warning, information and attention notices are announced
 * politely (role "status"). The attention variant puts an icon with its words, so colour never carries the meaning
 * alone.
 */
export function Alert({ className, variant, children, ...props }: AlertProps) {
  const isError = variant === 'danger' || variant === 'destructive';
  return (
    <div role={isError ? 'alert' : 'status'} className={cn(alertVariants({ variant }), className)} {...props}>
      {variant === 'attention' ? (
        <>
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0">{children}</div>
        </>
      ) : (
        children
      )}
    </div>
  );
}
