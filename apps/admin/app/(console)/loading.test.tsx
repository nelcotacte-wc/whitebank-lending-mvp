import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import Loading from './loading';

it('announces loading as a polite status, not as a page heading', () => {
  render(<Loading />);

  const status = screen.getByRole('status');
  expect(status).toHaveTextContent('Loading…');
  expect(status).toHaveAttribute('aria-live', 'polite');
  expect(screen.queryByRole('heading')).not.toBeInTheDocument();
});

it('uses the shared placeholder style (console-ux: Same loading view in both consoles)', () => {
  const { container } = render(<Loading />);

  const blocks = container.querySelectorAll('span[aria-hidden="true"].animate-pulse');
  expect(blocks.length).toBeGreaterThan(0);
  expect(blocks[0]).toHaveClass('bg-secondary', 'rounded-sm');
});

it('keeps the Simulated services layout: a header stub and placeholder cards, inside exactly one main', () => {
  const { container } = render(<Loading />);

  const grid = container.querySelector('.grid');
  expect(grid).not.toBeNull();
  expect(grid?.children).toHaveLength(5);
  expect(screen.getAllByRole('main')).toHaveLength(1);
  expect(container.querySelectorAll('main')).toHaveLength(1);
  expect(screen.getByRole('main')).toContainElement(screen.getByRole('status'));
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
});

it('puts the header stub first and uses the real two-column grid of the page', () => {
  const { container } = render(<Loading />);
  const main = screen.getByRole('main');
  const visible = Array.from(screen.getByRole('status').children).filter((child) => !child.classList.contains('sr-only'));

  expect(visible[0]).toHaveAttribute('data-skeleton', 'header');
  expect(main).toContainElement(screen.getByRole('status'));
  expect(container.querySelector('.grid')).toHaveClass('grid-cols-1', 'gap-4', 'md:grid-cols-2');
  expect(main).toHaveClass('md:p-0');
});
