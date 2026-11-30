import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import CaseLoading from './cases/[id]/loading';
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

it('keeps the list layout: a header stub and placeholder rows inside exactly one main (console-ux: Loading keeps the list layout)', () => {
  const { container } = render(<Loading />);

  expect(container.querySelectorAll('main')).toHaveLength(1);
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
  const rows = container.querySelector('.overflow-hidden.rounded-lg');
  expect(rows?.children.length).toBeGreaterThan(1);
});

it('uses the case list container, so the content does not jump (console-ux: Loading keeps the list layout)', () => {
  const { container } = render(<Loading />);

  expect(container.querySelector('main')).toHaveClass('mx-auto', 'w-full', 'max-w-6xl', 'p-4', 'sm:p-8', 'md:p-0');
});

it('holds a header placeholder with an action slot and a tabs row above the rows', () => {
  const { container } = render(<Loading />);
  const header = container.querySelector('[data-skeleton="header"]');
  const tabs = container.querySelector('[data-skeleton="tabs"]');
  const rows = container.querySelector('.overflow-hidden.rounded-lg');

  expect(header?.querySelectorAll('span[aria-hidden="true"]').length).toBeGreaterThanOrEqual(3);
  expect(tabs).not.toBeNull();
  expect(header?.compareDocumentPosition(tabs as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(tabs?.compareDocumentPosition(rows as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(screen.getByRole('status')).toHaveTextContent('Loading…');
});

it('keeps the case page layout: placeholders for the summary and two columns of cards (console-ux: Loading keeps the case page layout)', () => {
  const { container } = render(<CaseLoading />);

  expect(container.querySelectorAll('main')).toHaveLength(1);
  expect(screen.getByRole('status')).toHaveTextContent('Loading…');
  expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
  expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  expect(container.querySelector('.flex-row-reverse')?.children).toHaveLength(2);
});

it('keeps the header stub as the first visible child, the status text being visually hidden', () => {
  render(<Loading />);
  const children = Array.from(screen.getByRole('status').children);
  const visible = children.filter((child) => !child.classList.contains('sr-only'));

  expect(children[0]).toHaveClass('sr-only');
  expect(visible[0]).toHaveAttribute('data-skeleton', 'header');
});

it('gives the case page loading the same container as the case page, without doubled padding', () => {
  const { container } = render(<CaseLoading />);

  expect(container.querySelector('main')).toHaveClass('mx-auto', 'max-w-6xl', 'p-4', 'sm:p-8', 'md:p-0');
});

it('holds placeholders for the case header, a four-tab bar, a progress row, the outcome banner and the two-area grid (case-page-layout: Loading keeps the case page layout)', () => {
  const { container } = render(<CaseLoading />);
  const order = ['case-header', 'case-tabs', 'case-progress', 'case-banner', 'case-grid'].map((name) => container.querySelector(`[data-skeleton="${name}"]`));

  order.forEach((node) => expect(node).not.toBeNull());
  for (let i = 1; i < order.length; i += 1) {
    expect(order[i - 1]?.compareDocumentPosition(order[i] as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  }
  expect(order[1]?.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(4);
  expect(order[2]?.querySelectorAll('span[aria-hidden="true"]').length).toBeGreaterThan(1);
});
