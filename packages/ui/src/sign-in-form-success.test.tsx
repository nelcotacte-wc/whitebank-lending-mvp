import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInForm } from './components/sign-in-form';
import type { SignInFailure } from './sign-in-schema';

const UNEXPECTED = 'Sign-in could not be completed. Try again shortly.';

/** Records whether an error alert was in the page at any moment, not just at the end. */
function watchForAlerts() {
  let seen = false;
  const check = () => {
    if (document.querySelector('[role="alert"]') !== null) {
      seen = true;
    }
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  return {
    sawAlert: () => {
      check();
      observer.takeRecords();
      observer.disconnect();
      return seen;
    },
  };
}

async function fillAndSubmit() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), 'paolo.tan@whitebank.test');
  await user.type(screen.getByLabelText('Password'), 'synthetic-demo-password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SignInForm (staff-sign-in: Successful sign-in in the console shows no error)', () => {
  it('shows no error at any point when the action resolves undefined, as a redirecting Server Action does', async () => {
    const action = vi.fn().mockResolvedValue(undefined);
    render(<SignInForm title="Staff console" action={action} />);
    const watcher = watchForAlerts();

    await fillAndSubmit();
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(watcher.sawAlert()).toBe(false);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(UNEXPECTED)).not.toBeInTheDocument();
  });

  it('keeps the submit button pending and disabled after success, until the page changes', async () => {
    const action = vi.fn().mockResolvedValue(undefined);
    render(<SignInForm title="Staff console" action={action} />);

    await fillAndSubmit();
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));

    const button = screen.getByRole('button', { name: /Signing in/ });
    expect(button).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  it('does not send a second sign-in when the pending button is clicked after success', async () => {
    const action = vi.fn().mockResolvedValue(undefined);
    render(<SignInForm title="Staff console" action={action} />);

    await fillAndSubmit();
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await userEvent.setup().click(screen.getByRole('button', { name: /Signing in/ }));

    expect(action).toHaveBeenCalledTimes(1);
  });

  it('clears an earlier failure message when the next attempt succeeds', async () => {
    const failure: SignInFailure = { ok: false, message: 'The email or password is incorrect.', fieldErrors: [] };
    const action = vi.fn().mockResolvedValueOnce(failure).mockResolvedValueOnce(undefined);
    render(<SignInForm title="Staff console" action={action} />);
    await fillAndSubmit();
    expect(await screen.findByRole('alert')).toHaveTextContent('The email or password is incorrect.');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Signing in/ })).toBeDisabled();
  });

  it('still shows the API message when the action resolves a failure', async () => {
    const failure: SignInFailure = { ok: false, message: 'The email or password is incorrect.', fieldErrors: [] };
    render(<SignInForm title="Staff console" action={vi.fn().mockResolvedValue(failure)} />);

    await fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent('The email or password is incorrect.');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('still shows field errors when the action resolves a failure with fields', async () => {
    const failure: SignInFailure = {
      ok: false,
      message: 'The request has invalid input',
      fieldErrors: [{ field: 'password', message: 'password must not be empty' }],
    };
    render(<SignInForm title="Staff console" action={vi.fn().mockResolvedValue(failure)} />);

    await fillAndSubmit();

    expect(await screen.findByText('password must not be empty')).toBeVisible();
  });

  it('still shows the generic retry message when the action throws, and lets the user try again', async () => {
    render(<SignInForm title="Staff console" action={vi.fn().mockRejectedValue(new Error('boom'))} />);

    await fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent(UNEXPECTED);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });
});
