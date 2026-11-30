import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Tabs } from './components/tabs';

afterEach(cleanup);

const TABS = [
  { label: 'Cases', href: '/cases' },
  { label: 'Booking exceptions', href: '/cases?view=booking-exceptions' },
];

describe('Tabs', () => {
  it('is a navigation with its name and one link per tab', () => {
    render(<Tabs label="Case list views" tabs={TABS} activeHref="/cases" />);

    const nav = screen.getByRole('navigation', { name: 'Case list views' });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cases' })).toHaveAttribute('href', '/cases');
    expect(screen.getByRole('link', { name: 'Booking exceptions' })).toHaveAttribute('href', '/cases?view=booking-exceptions');
  });

  it('marks only the open tab as the current page', () => {
    render(<Tabs label="Case list views" tabs={TABS} activeHref="/cases?view=booking-exceptions" />);

    expect(screen.getByRole('link', { name: 'Booking exceptions' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Cases' })).not.toHaveAttribute('aria-current');
  });

  it('keeps every tab at the 44 px tap height', () => {
    render(<Tabs label="Case list views" tabs={TABS} activeHref="/cases" />);

    for (const link of screen.getAllByRole('link')) expect(link).toHaveClass('min-h-touch');
  });
});
