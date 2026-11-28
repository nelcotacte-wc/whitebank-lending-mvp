import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';
import { FIELD_CLASS } from './field-class';

export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return <input type={type} className={cn(FIELD_CLASS, className)} {...props} />;
}
