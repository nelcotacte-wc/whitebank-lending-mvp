import { compareDecimal, isDecimalString, type OfferView } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';
import { Fact, FactList } from './fact-list';
import { formatCalendarDate } from './format-date';
import { formatRatePercent } from './format-rate';
import { Money, pesos } from './money';
import { SimulatedNote } from './simulated-note';

/** The part of an offer the figures show. Every amount and rate is the decimal string the core banking service quoted. */
export type OfferFiguresData = Pick<
  OfferView,
  | 'amount'
  | 'tenorMonths'
  | 'monthlyAddOnRatePercent'
  | 'regularInstalment'
  | 'finalInstalment'
  | 'instalmentCount'
  | 'interest'
  | 'totalOfPayments'
  | 'processingFee'
  | 'valueDate'
  | 'quoteProvider'
  | 'quoteReference'
>;

export interface OfferFiguresProps {
  readonly offer: OfferFiguresData;
  readonly className?: string;
}

/**
 * The instalments as the core quoted them: "35 × ₱5,253.33, then ₱5,253.45", or "24 × ₱8,050.00" when the last
 * one equals the others. The count is a whole number of instalments; the amounts are compared and shown as text.
 */
export function offerInstalmentsText(
  offer: Pick<OfferView, 'regularInstalment' | 'finalInstalment' | 'instalmentCount'>,
): string {
  const { regularInstalment, finalInstalment, instalmentCount } = offer;
  const sameAmount =
    isDecimalString(regularInstalment) &&
    isDecimalString(finalInstalment) &&
    compareDecimal(regularInstalment, finalInstalment) === 0;
  if (instalmentCount <= 1) {
    return `${instalmentCount} × ${pesos(finalInstalment)}`;
  }
  if (sameAmount) {
    return `${instalmentCount} × ${pesos(regularInstalment)}`;
  }
  return `${instalmentCount - 1} × ${pesos(regularInstalment)}, then ${pesos(finalInstalment)}`;
}

/** The sentence about the quote date: the amounts do not move with it, the due dates do. */
export function quoteDateText(valueDate: string): string {
  return `Quoted on ${formatCalendarDate(valueDate)}. Due dates are fixed when the loan is booked.`;
}

/**
 * The figures of an offer, read from what the simulated core banking service quoted (nothing is computed here),
 * with the Simulated label, who quoted it, the quote reference and the quote date.
 */
export function OfferFigures({ offer, className }: OfferFiguresProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)}>
      <SimulatedNote>Quoted by core banking</SimulatedNote>
      <FactList>
        <Fact label="Amount">
          <Money amount={offer.amount} />
        </Fact>
        <Fact label="Tenor">{offer.tenorMonths} months</Fact>
        <Fact label="Monthly rate">{formatRatePercent(offer.monthlyAddOnRatePercent)} a month</Fact>
        <Fact label="Instalments">{offerInstalmentsText(offer)}</Fact>
        <Fact label="Interest">
          <Money amount={offer.interest} />
        </Fact>
        <Fact label="Total of payments">
          <Money amount={offer.totalOfPayments} />
        </Fact>
        <Fact label="Processing fee">
          <Money amount={offer.processingFee} />
        </Fact>
        <Fact label="Quote reference"><span className="break-all">{offer.quoteReference}</span></Fact>
        <Fact label="Quoted by">{offer.quoteProvider}</Fact>
      </FactList>
      <p className="break-words text-sm text-muted-foreground">{quoteDateText(offer.valueDate)}</p>
    </div>
  );
}
