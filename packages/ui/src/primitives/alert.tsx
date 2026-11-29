import { cva, type VariantProps } from 'class-variance-authority';
import { CircleAlert } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

const alertVariants = cva('w-full rounded-md border px-4 py-3 text-sm break-words', {
  variants: {
    variant: {
      info: 'border-border bg-info-soft text-info-soft-foreground',
      destructive: 'border-destructive bg-destructive-soft text-destructive-soft-foreground',
      attention: 'flex items-start gap-2 border-border bg-info-soft text-info-soft-foreground',
    },
  },
  defaultVariants: { variant: 'info' },
});

export interface AlertProps extends ComponentProps<'div'>, VariantProps<typeof alertVariants> {}

/**
 * Errors are announced at once (role "alert"); information and attention notices are announced politely (role "status").
 * The attention variant is for a state worth knowing about that is not a failure; an icon goes with its words, so colour
 * never carries the meaning alone.
 */
export function Alert({ className, variant, children, ...props }: AlertProps) {
  return (
    <div
      role={variant === 'destructive' ? 'alert' : 'status'}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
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
