import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BookingFigures, type BookingFiguresOffer } from './components/booking-figures';

const MARIA: BookingFiguresOffer = {
  amount: '150000.00',
  tenorMonths: 24,
  regularInstalment: '8050.00',
  finalInstalment: '8050.00',
  instalmentCount: 24,
};

describe('BookingFigures', () => {
  it('shows the amount and term, the instalments, the processing fee and the net proceeds as the API sent them', () => {
    render(<BookingFigures offer={MARIA} processingFee="3000.00" netProceeds="147000.00" />);

    expect(screen.getByText('₱150,000.00')).toBeVisible();
    expect(screen.getByText(/over 24 months/)).toBeVisible();
    expect(screen.getByText('24 × ₱8,050.00')).toBeVisible();
    expect(screen.getByText('₱3,000.00')).toBeVisible();
    expect(screen.getByText('₱147,000.00')).toBeVisible();
  });

  it('labels the four facts', () => {
    const { container } = render(<BookingFigures offer={MARIA} processingFee="3000.00" netProceeds="147000.00" />);

    const list = container.querySelector('dl') as HTMLElement;
    for (const label of ['Amount', 'Instalments', 'Processing fee', 'Net proceeds']) {
      expect(within(list).getByText(label)).toBeVisible();
    }
  });

  it('words the final instalment when it differs', () => {
    render(<BookingFigures offer={{ ...MARIA, regularInstalment: '5253.33', finalInstalment: '5253.45' }} processingFee="2400.00" netProceeds="117600.00" />);

    expect(screen.getByText('23 × ₱5,253.33, then ₱5,253.45')).toBeVisible();
  });

  it('shows an amount it cannot read as received, never as a wrong figure', () => {
    render(<BookingFigures offer={MARIA} processingFee="n/a" netProceeds="147000.00" />);

    expect(screen.getByText('n/a')).toBeVisible();
  });
});
