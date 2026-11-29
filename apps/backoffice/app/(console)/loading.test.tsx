import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import Loading from './loading';

it('announces loading as a status, not as a page heading', () => {
  render(<Loading />);

  expect(screen.getByRole('status')).toHaveTextContent('Loading…');
  expect(screen.queryByRole('heading')).not.toBeInTheDocument();
});

it('looks the same as the admin console loading view (console-ux: Same loading view in both consoles)', () => {
  const { container } = render(<Loading />);

  expect(container.innerHTML).toBe(
    '<main class="mx-auto w-full max-w-3xl p-4 sm:p-8" aria-busy="true"><p role="status" class="text-xl font-semibold text-muted-foreground">Loading…</p></main>',
  );
});
