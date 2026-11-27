import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import HomePage from './page';

describe('Customer site placeholder (local-stack)', () => {
  it('says the customer site is not part of this MVP', () => {
    render(<HomePage />);

    expect(screen.getByRole('heading', { level: 1, name: /customer site is not part of this MVP/i })).toBeVisible();
    expect(screen.getByText(/outside its scope and has not been built/i)).toBeVisible();
  });

  it('has exactly one page heading', () => {
    render(<HomePage />);

    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('offers no form, no input and no button to apply or sign in', () => {
    const { container } = render(<HomePage />);

    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('input, textarea, select')).toBeNull();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByLabelText(/email|password/i)).not.toBeInTheDocument();
  });

  it('offers no link at all, so no sign-in link and no link to a console or an application', () => {
    const { container } = render(<HomePage />);

    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(container.querySelector('a, [href]')).toBeNull();
    expect(screen.queryByRole('link', { name: /sign in|apply/i })).not.toBeInTheDocument();
  });

  it('does not carry a call to apply for a loan', () => {
    render(<HomePage />);

    expect(screen.queryByRole('button', { name: /apply|sign in|log in/i })).not.toBeInTheDocument();
  });
});
