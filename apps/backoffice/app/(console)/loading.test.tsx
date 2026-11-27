import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import Loading from './loading';

it('announces loading as a status, not as a page heading', () => {
  render(<Loading />);

  expect(screen.getByRole('status')).toHaveTextContent('Loading…');
  expect(screen.queryByRole('heading')).not.toBeInTheDocument();
});
