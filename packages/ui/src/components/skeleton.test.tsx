import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CaseListSkeleton, CasePageSkeleton, ReadOnlyPageSkeleton, ServicesSkeleton } from './skeleton';

describe.each([
  ['CaseListSkeleton', <CaseListSkeleton key="a" />],
  ['CasePageSkeleton', <CasePageSkeleton key="b" />],
  ['ServicesSkeleton', <ServicesSkeleton key="c" />],
  ['ReadOnlyPageSkeleton', <ReadOnlyPageSkeleton key="d" />],
])('%s', (_name, element) => {
  it('exposes "Loading…" in a polite, busy status region and is not an alert', () => {
    render(element);
    const region = screen.getByRole('status');
    expect(region.textContent).toContain('Loading…');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('CaseListSkeleton', () => {
  it('draws the requested number of placeholder rows', () => {
    const { container } = render(<CaseListSkeleton rows={3} />);
    expect(container.querySelectorAll('.border-t')).toHaveLength(3);
  });
});

describe.each([
  ['CaseListSkeleton', <CaseListSkeleton key="a" />],
  ['ServicesSkeleton', <ServicesSkeleton key="b" />],
])('%s keeps the header where the real header sits', (_name, element) => {
  it('hides the status text visually and puts the header stub first', () => {
    const { container } = render(element);
    const region = screen.getByRole('status');
    const visible = Array.from(region.children).filter((child) => !child.classList.contains('sr-only'));

    expect(region.textContent).toContain('Loading…');
    expect(Array.from(region.children).find((child) => child.classList.contains('sr-only'))).toHaveTextContent('Loading…');
    expect(visible[0]).toHaveAttribute('data-skeleton', 'header');
    expect(container.querySelector('.text-muted-foreground')).toBeNull();
  });

  it('sizes the header stub like PageHeader: a 20px context line, a 1.15 heading line, the same gaps', () => {
    const { container } = render(element);
    const header = container.querySelector('[data-skeleton="header"]');

    expect(header).toHaveClass('flex', 'flex-col', 'gap-2');
    expect(header?.querySelector('.gap-1\\.5')).not.toBeNull();
    expect(header?.querySelector('.h-5')).not.toBeNull();
    expect(header?.querySelector('.h-\\[1\\.869rem\\]')).not.toBeNull();
  });
});

describe('ServicesSkeleton', () => {
  it('uses the real two-column grid with five placeholder cards', () => {
    const { container } = render(<ServicesSkeleton />);
    const grid = container.querySelector('.grid');

    expect(grid).toHaveClass('grid-cols-1', 'gap-4', 'md:grid-cols-2');
    expect(grid?.children).toHaveLength(5);
  });
});
