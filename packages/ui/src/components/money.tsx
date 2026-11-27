import { formatPesos, isDecimalString } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';

export interface MoneyProps {
  /** A decimal string such as "189119.88". Never a number. */
  readonly amount: string;
  readonly className?: string;
}

/** Pesos to the centavo through core's formatPesos; a value that is not a plain decimal is shown as received rather than formatted wrongly. */
export function Money({ amount, className }: MoneyProps) {
  return <span className={cn('whitespace-nowrap tabular-nums', className)}>{isDecimalString(amount) ? formatPesos(amount) : amount}</span>;
}
