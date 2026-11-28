import type { OfferView } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';
import { Fact, FactList } from './fact-list';
import { Money } from './money';
import { offerInstalmentsText } from './offer-figures';

/** The part of an offer a booking shows: the amount, the term and the instalments the core quoted. */
export type BookingFiguresOffer = Pick<
  OfferView,
  'amount' | 'tenorMonths' | 'regularInstalment' | 'finalInstalment' | 'instalmentCount'
>;

export interface BookingFiguresProps {
  readonly offer: BookingFiguresOffer;
  /** The processing fee, a decimal string. */
  readonly processingFee: string;
  /** The amount paid out after the fee, a decimal string. */
  readonly netProceeds: string;
  readonly className?: string;
}

/**
 * The figures a booking is made on, as the API sent them (nothing is computed here): the amount and term, the
 * instalments, the processing fee and the net proceeds. The booking panel and the check panel show the same four.
 */
export function BookingFigures({ offer, processingFee, netProceeds, className }: BookingFiguresProps) {
  return (
    <FactList className={cn(className)}>
      <Fact label="Amount">
        <Money amount={offer.amount} /> over {offer.tenorMonths} months
      </Fact>
      <Fact label="Instalments">{offerInstalmentsText(offer)}</Fact>
      <Fact label="Processing fee">
        <Money amount={processingFee} />
      </Fact>
      <Fact label="Net proceeds">
        <Money amount={netProceeds} />
      </Fact>
    </FactList>
  );
}
