import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageLinks } from './page-links';

const OLDER = '/cases?cursor=9f000000-0000-4000-8000-000000001020';
const NEWEST = '/cases';

describe('PageLinks', () => {
  it('offers only "Show older cases" on the first page of a long list', () => {
    render(<PageLinks olderHref={OLDER} />);

    const nav = screen.getByRole('navigation', { name: 'Case pages' });
    expect(within(nav).getAllByRole('link').map((link) => link.textContent?.trim())).toEqual(['Show older cases']);
    expect(screen.getByRole('link', { name: 'Show older cases' })).toHaveAttribute('href', OLDER);
    expect(screen.queryByRole('link', { name: 'Back to newest' })).not.toBeInTheDocument();
  });

  it('offers only "Back to newest" on the last page, and the arrow is not part of the link name', () => {
    render(<PageLinks newestHref={NEWEST} />);

    const link = screen.getByRole('link', { name: 'Back to newest' });
    expect(link).toHaveAttribute('href', NEWEST);
    expect(link).toHaveTextContent('← Back to newest');
    expect(link.querySelector('[aria-hidden="true"]')).toHaveTextContent('←');
    expect(screen.queryByRole('link', { name: 'Show older cases' })).not.toBeInTheDocument();
  });

  it('offers both on a middle page, newest first in reading order', () => {
    render(<PageLinks olderHref={OLDER} newestHref={NEWEST} />);

    const names = within(screen.getByRole('navigation', { name: 'Case pages' }))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(names).toEqual([NEWEST, OLDER]);
  });

  it('draws nothing when there is no other page, and shows no total or page number', () => {
    const { container } = render(<PageLinks />);

    expect(container).toBeEmptyDOMElement();
  });

  it('makes each link 44 px tall and lets them wrap at phone width, with no fixed width', () => {
    render(<PageLinks olderHref={OLDER} newestHref={NEWEST} />);

    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveClass('min-h-touch');
    }
    const nav = screen.getByRole('navigation', { name: 'Case pages' });
    expect(nav).toHaveClass('flex-wrap');
    expect(nav.outerHTML).not.toMatch(/[ "](w-\[|min-w-[1-9[])|\[\d+(px|rem)\]/);
    expect(nav).not.toHaveTextContent(/\d/);
  });
});
