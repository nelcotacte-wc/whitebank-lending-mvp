import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignInForm } from './components/sign-in-form';
import { INVALID_INPUT_MESSAGE, type SignInFailure } from './sign-in-schema';

function failure(message: string, fieldErrors: SignInFailure['fieldErrors'] = []): SignInFailure {
  return { ok: false, message, fieldErrors };
}

async function fillAndSubmit(email: string, password: string) {
  const user = userEvent.setup();
  if (email !== '') {
    await user.type(screen.getByLabelText('Email'), email);
  }
  if (password !== '') {
    await user.type(screen.getByLabelText('Password'), password);
  }
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('SignInForm field errors from a 422 errors[] list', () => {
  it('shows each field message next to its own field and the form message above', async () => {
    const action = vi.fn().mockResolvedValue(
      failure('The request has invalid input', [
        { field: 'email', message: 'email must be an email address' },
        { field: 'password', message: 'password must not be empty' },
      ]),
    );
    render(<SignInForm title="Staff console" action={action} />);

    await fillAndSubmit('paolo.tan@whitebank.test', 'x');

    expect(await screen.findByText('email must be an email address')).toBeVisible();
    expect(screen.getByText('password must not be empty')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('The request has invalid input');
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
  });

  it('ignores a field error for a field the form does not have, such as "console"', async () => {
    const action = vi.fn().mockResolvedValue(failure('The request has invalid input', [{ field: 'console', message: 'console is unknown' }]));
    render(<SignInForm title="Staff console" action={action} />);

    await fillAndSubmit('paolo.tan@whitebank.test', 'x');

    expect(await screen.findByRole('alert')).toHaveTextContent('The request has invalid input');
    expect(screen.queryByText('console is unknown')).not.toBeInTheDocument();
  });
});

describe('SignInForm client-side validation', () => {
  it('lists the email and password fields and does not call the action for a malformed email and no password', async () => {
    const action = vi.fn();
    render(<SignInForm title="Staff console" action={action} />);

    await fillAndSubmit('paolo', '');

    expect(await screen.findByText('Enter a valid email address.')).toBeVisible();
    expect(screen.getByText('Enter your password.')).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it('asks for the email when it is blank', async () => {
    const action = vi.fn();
    render(<SignInForm title="Staff console" action={action} />);

    await fillAndSubmit('', 'secret');

    expect(await screen.findByText('Enter your email.')).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it('refuses a password of 73 bytes and accepts one of 72 bytes', async () => {
    const action = vi.fn().mockResolvedValue(failure('nope'));
    const { unmount } = render(<SignInForm title="Staff console" action={action} />);
    await fillAndSubmit('paolo.tan@whitebank.test', 'a'.repeat(73));
    expect(await screen.findByText('Use at most 72 bytes.')).toBeVisible();
    expect(action).not.toHaveBeenCalled();
    unmount();

    render(<SignInForm title="Staff console" action={action} />);
    await fillAndSubmit('paolo.tan@whitebank.test', 'a'.repeat(72));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
  });

  it('counts bytes, not characters, for the password length', async () => {
    const action = vi.fn();
    render(<SignInForm title="Staff console" action={action} />);

    // 37 two-byte characters are 74 bytes but only 37 characters.
    await fillAndSubmit('paolo.tan@whitebank.test', 'é'.repeat(37));

    expect(await screen.findByText('Use at most 72 bytes.')).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it('trims the email before it is sent', async () => {
    const action = vi.fn().mockResolvedValue(failure('nope'));
    render(<SignInForm title="Staff console" action={action} />);

    await fillAndSubmit('  paolo.tan@whitebank.test  ', 'secret');

    await waitFor(() => expect(action).toHaveBeenCalledWith({ email: 'paolo.tan@whitebank.test', password: 'secret' }));
  });
});

describe('SignInForm API messages', () => {
  it('shows the 401 INVALID_CREDENTIALS message from the API', async () => {
    const detail = 'The email or password is incorrect.';
    render(<SignInForm title="Staff console" action={vi.fn().mockResolvedValue(failure(detail))} />);

    await fillAndSubmit('paolo.tan@whitebank.test', 'wrong');

    expect(await screen.findByRole('alert')).toHaveTextContent(detail);
  });

  it('shows the 403 CONSOLE_NOT_ALLOWED message that points to the staff console', async () => {
    const detail = 'Your account cannot use the admin console. Use the staff console instead.';
    render(<SignInForm title="Admin console" action={vi.fn().mockResolvedValue(failure(detail))} />);

    await fillAndSubmit('paolo.tan@whitebank.test', 'right');

    expect(await screen.findByRole('alert')).toHaveTextContent('Use the staff console instead.');
  });

  it('shows the 429 message from the API', async () => {
    const detail = 'Too many sign-in attempts. Try again in 60 seconds.';
    render(<SignInForm title="Staff console" action={vi.fn().mockResolvedValue(failure(detail))} />);

    await fillAndSubmit('paolo.tan@whitebank.test', 'right');

    expect(await screen.findByRole('alert')).toHaveTextContent(detail);
  });

  it('shows the fixed invalid-input message the Server Action returns', async () => {
    render(<SignInForm title="Staff console" action={vi.fn().mockResolvedValue(failure(INVALID_INPUT_MESSAGE))} />);

    await fillAndSubmit('paolo.tan@whitebank.test', 'right');

    expect(await screen.findByRole('alert')).toHaveTextContent(INVALID_INPUT_MESSAGE);
  });

  it('replaces the previous error when the next attempt fails differently', async () => {
    const action = vi.fn().mockResolvedValueOnce(failure('First failure.')).mockResolvedValueOnce(failure('Second failure.'));
    render(<SignInForm title="Staff console" action={action} />);
    await fillAndSubmit('paolo.tan@whitebank.test', 'right');
    expect(await screen.findByText('First failure.')).toBeVisible();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Second failure.')).toBeVisible();
    expect(screen.queryByText('First failure.')).not.toBeInTheDocument();
  });

  it('shows a generic retry message when the action throws, without leaking the thrown text', async () => {
    const action = vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.1:3000 password=hunter2'));
    render(<SignInForm title="Staff console" action={action} />);

    await fillAndSubmit('paolo.tan@whitebank.test', 'right');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Sign-in could not be completed. Try again shortly.');
    expect(alert).not.toHaveTextContent('ECONNREFUSED');
    expect(alert).not.toHaveTextContent('hunter2');
  });
});

describe('SignInForm while a sign-in is pending', () => {
  it('disables the submit button and sends only one request when clicked twice', async () => {
    let resolve: (value: SignInFailure) => void = () => undefined;
    const action = vi.fn().mockImplementation(() => new Promise<SignInFailure>((r) => (resolve = r)));
    render(<SignInForm title="Staff console" action={action} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Email'), 'paolo.tan@whitebank.test');
    await user.type(screen.getByLabelText('Password'), 'right');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    const pending = await screen.findByRole('button', { name: /Signing in/ });
    expect(pending).toBeDisabled();
    await user.click(pending);
    expect(action).toHaveBeenCalledTimes(1);

    resolve(failure('done'));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled();
  });
});

describe('SignInForm notice', () => {
  it('shows the notice it is given as a status message', () => {
    render(<SignInForm title="Staff console" action={vi.fn()} notice="Your session expired. Sign in again." />);

    expect(screen.getByRole('status')).toHaveTextContent('Your session expired. Sign in again.');
  });

  it('shows no notice when none is given', () => {
    render(<SignInForm title="Staff console" action={vi.fn()} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names the console in its heading and in the form label', () => {
    render(<SignInForm title="Admin console" action={vi.fn()} />);

    expect(screen.getByRole('form', { name: 'Admin console sign-in' })).toBeInTheDocument();
    expect(screen.getByText('Admin console')).toBeVisible();
  });

  it('keeps the password field masked', () => {
    render(<SignInForm title="Staff console" action={vi.fn()} />);

    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });
});
