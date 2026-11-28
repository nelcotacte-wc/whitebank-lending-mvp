import { formatPesos, isDecimalString } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';

/** Pesos to the centavo through core's formatPesos; a value that is not a plain decimal is returned as received rather than formatted wrongly. */
export function pesos(amount: string): string {
  return isDecimalString(amount) ? formatPesos(amount) : amount;
}

export interface MoneyProps {
  /** A decimal string such as "189119.88". Never a number. */
  readonly amount: string;
  readonly className?: string;
}

/** An amount as `pesos` formats it, kept on one line. */
export function Money({ amount, className }: MoneyProps) {
  return <span className={cn('whitespace-nowrap tabular-nums', className)}>{pesos(amount)}</span>;
}
