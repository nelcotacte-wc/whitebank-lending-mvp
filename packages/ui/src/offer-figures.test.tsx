import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatCalendarDate } from './components/format-date';
import { OfferFigures, type OfferFiguresData, offerInstalmentsText, quoteDateText } from './components/offer-figures';

const JOEL: OfferFiguresData = {
  amount: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6000',
  regularInstalment: '5253.33',
  finalInstalment: '5253.45',
  instalmentCount: 36,
  interest: '69120.00',
  totalOfPayments: '189120.00',
  processingFee: '2400.00',
  valueDate: '2026-11-28',
  quoteProvider: 'Simulated core banking',
  quoteReference: 'SIM-QT-fedcba9876543210',
};

const MARIA: OfferFiguresData = {
  ...JOEL,
  amount: '150000.00',
  tenorMonths: 24,
  monthlyAddOnRatePercent: '1.2000',
  regularInstalment: '8050.00',
  finalInstalment: '8050.00',
  instalmentCount: 24,
  interest: '43200.00',
  totalOfPayments: '193200.00',
  processingFee: '3000.00',
};

describe('formatCalendarDate', () => {
  it('reads the day from the text, without a time zone', () => {
    expect(formatCalendarDate('2026-11-28')).toBe('28 Nov 2026');
    expect(formatCalendarDate('2027-01-01')).toBe('1 Jan 2027');
  });

  it('shows what is not a calendar date as received', () => {
    expect(formatCalendarDate('2026-13-40')).toBe('2026-13-40');
    expect(formatCalendarDate('soon')).toBe('soon');
  });
});

describe('offerInstalmentsText', () => {
  it('says n-1 regular instalments, then the final one, when they differ', () => {
    expect(offerInstalmentsText(JOEL)).toBe('35 × ₱5,253.33, then ₱5,253.45');
  });

  it('says n regular instalments when the last equals the others', () => {
    expect(offerInstalmentsText(MARIA)).toBe('24 × ₱8,050.00');
  });

  it('treats 8050.0 and 8050.00 as the same amount', () => {
    expect(offerInstalmentsText({ ...MARIA, finalInstalment: '8050.0' })).toBe('24 × ₱8,050.00');
  });

  it('shows a single instalment as one', () => {
    expect(offerInstalmentsText({ ...MARIA, instalmentCount: 1 })).toBe('1 × ₱8,050.00');
  });
});

describe('quoteDateText', () => {
  it('names the quote date and says due dates are fixed at booking', () => {
    expect(quoteDateText('2026-11-28')).toBe('Quoted on 28 Nov 2026. Due dates are fixed when the loan is booked.');
  });
});

describe('OfferFigures', () => {
  it('shows every figure as the core quoted it, with the Simulated label and the quote reference', () => {
    render(<OfferFigures offer={JOEL} />);

    expect(screen.getByText('Simulated')).toBeVisible();
    expect(screen.getByText('Quoted by core banking')).toBeVisible();
    expect(screen.getByText('₱120,000.00')).toBeVisible();
    expect(screen.getByText('36 months')).toBeVisible();
    expect(screen.getByText('1.6% a month')).toBeVisible();
    expect(screen.getByText('35 × ₱5,253.33, then ₱5,253.45')).toBeVisible();
    expect(screen.getByText('₱69,120.00')).toBeVisible();
    expect(screen.getByText('₱189,120.00')).toBeVisible();
    expect(screen.getByText('₱2,400.00')).toBeVisible();
    expect(screen.getByText('SIM-QT-fedcba9876543210')).toBeVisible();
    expect(screen.getByText('Simulated core banking')).toBeVisible();
  });

  it('shows the quote date and the due-date note', () => {
    render(<OfferFigures offer={JOEL} />);

    expect(screen.getByText('Quoted on 28 Nov 2026. Due dates are fixed when the loan is booked.')).toBeVisible();
  });

  it('shows equal instalments as n × regular', () => {
    render(<OfferFigures offer={MARIA} />);

    expect(screen.getByText('24 × ₱8,050.00')).toBeVisible();
  });
});

describe('OfferFigures monthly rate', () => {
  it.each([
    ['1.6000', '1.6% a month'],
    ['1.2000', '1.2% a month'],
    ['2.0000', '2% a month'],
    ['1.25', '1.25% a month'],
  ])('reads the quoted rate %s as %s, the way the approval confirmation does, without rounding', (rate, expected) => {
    render(<OfferFigures offer={{ ...JOEL, monthlyAddOnRatePercent: rate }} />);

    expect(screen.getByText(expected)).toBeVisible();
  });
});
