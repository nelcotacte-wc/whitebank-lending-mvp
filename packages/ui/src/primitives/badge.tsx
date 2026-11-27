import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

const badgeVariants = cva('inline-block rounded-sm px-2 py-0.5 text-sm font-medium', {
  variants: {
    variant: {
      secondary: 'bg-secondary text-secondary-foreground',
      outline: 'border border-border text-muted-foreground',
    },
  },
  defaultVariants: { variant: 'secondary' },
});

export interface BadgeProps extends ComponentProps<'span'>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
