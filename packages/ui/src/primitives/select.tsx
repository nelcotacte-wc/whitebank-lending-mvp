import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';
import { FIELD_CLASS } from './field-class';

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(FIELD_CLASS, className)} {...props} />;
}
