import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RootError from './error';

describe('root error backstop', () => {
  it('shows the bare error view and retries through the boundary', () => {
    const retry = vi.fn();

    render(<RootError error={new Error('a bug')} retry={retry} />);

    expect(screen.getByText('Something went wrong while loading this page. Try again.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
