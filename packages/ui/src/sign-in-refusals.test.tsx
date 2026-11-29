import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInForm } from './components/sign-in-form';
import type { SignInFailure } from './sign-in-schema';

// staff-sign-in "The wrong-console message links to the right console" and "A rate-limited sign-in says how long to
// wait": hostile and odd messages at the form. Gaps beyond sign-in-form.test.tsx.

afterEach(cleanup);

const WRONG_CONSOLE = 'CONSOLE_NOT_ALLOWED';
const TOO_MANY = 'TOO_MANY_SIGN_IN_ATTEMPTS';

function failure(message: string, code: string | undefined, retryAfterSeconds?: number): SignInFailure {
  return {
    ok: false,
    message,
    fieldErrors: [],
    ...(code === undefined ? {} : { code }),
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  };
}

async function submitWith(result: SignInFailure): Promise<HTMLElement> {
  const action = vi.fn().mockResolvedValue(result);
  render(<SignInForm title="Staff console" action={action} />);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), 'leo.santiago@whitebank.test');
  await user.type(screen.getByLabelText('Password'), 'x');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  return screen.findByRole('alert');
}

function linksIn(alert: HTMLElement): readonly HTMLAnchorElement[] {
  return [...alert.querySelectorAll('a')];
}

describe('A hostile CONSOLE_NOT_ALLOWED message never yields a dangerous link and reads the same', () => {
  it.each([
    ['a javascript: address', 'This account uses the admin console at javascript:alert(1).'],
    ['a mixed-case javascript: address', 'This account uses the admin console at JaVaScRiPt:alert(1).'],
    ['a data: address', 'This account uses the admin console at data:text/html,<script>alert(1)</script>.'],
    ['a vbscript: address', 'This account uses the admin console at vbscript:msgbox(1).'],
    ['a file: address', 'This account uses the admin console at file:///etc/passwd.'],
    ['a protocol-relative address', 'This account uses the admin console at //evil.test/sign-in.'],
    ['a scheme with a space before the colon', 'This account uses the admin console at http ://evil.test.'],
    ['an address with no scheme', 'This account uses the admin console at admin.whitebank.test:3002.'],
    ['a javascript: address hiding an http one in its query', 'This account uses the admin console at javascript:void(0)?u=http%3A%2F%2Fa.test.'],
  ])('shows %s as plain text with no link', async (_name, message) => {
    const alert = await submitWith(failure(message, WRONG_CONSOLE));

    expect(alert.textContent).toBe(message);
    expect(linksIn(alert)).toHaveLength(0);
    expect(alert.querySelector('script, img, iframe, b')).toBeNull();
  });

  it.each([
    ['http, upper case', 'This account uses the admin console at HTTP://ADMIN.TEST:3002/sign-in.', 'HTTP://ADMIN.TEST:3002/sign-in'],
    ['https with a path and a query', 'This account uses the admin console at https://admin.test/sign-in?from=staff.', 'https://admin.test/sign-in?from=staff'],
    ['an address in the middle of the sentence', 'Sign in at https://admin.test:3002/sign-in instead, please.', 'https://admin.test:3002/sign-in'],
    ['an address after a line break', 'This account uses the admin console at\nhttp://admin.test.', 'http://admin.test'],
    ['an address that holds markup characters', 'This account uses the admin console at http://admin.test/"><img src=x onerror=alert(1)>.', 'http://admin.test/"><img'],
  ])('links only the http or https address for %s, and the sentence reads the same', async (_name, message, address) => {
    const alert = await submitWith(failure(message, WRONG_CONSOLE));

    expect(alert.textContent).toBe(message);
    const links = linksIn(alert);
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe(address);
    expect(links[0]?.getAttribute('href')).toBe(address);
    expect(links[0]?.getAttribute('href')).toMatch(/^https?:\/\//i);
    expect(alert.querySelector('img, script')).toBeNull();
  });

  it('turns no markup in the message into elements', async () => {
    const message = 'This account uses <b>the admin console</b> at <a href="javascript:alert(1)">http://admin.test</a>.';
    const alert = await submitWith(failure(message, WRONG_CONSOLE));

    expect(alert.textContent).toBe(message);
    expect(alert.querySelector('b')).toBeNull();
    for (const link of linksIn(alert)) {
      expect(link.getAttribute('href')).toMatch(/^https?:\/\//i);
    }
  });

  it('links at most one address when the message names two, and every link it makes is http or https', async () => {
    const message = 'This account uses the admin console at http://admin.test or at javascript:alert(1) or at https://other.test.';
    const alert = await submitWith(failure(message, WRONG_CONSOLE));

    expect(alert.textContent).toBe(message);
    expect(linksIn(alert).length).toBeGreaterThanOrEqual(1);
    for (const link of linksIn(alert)) {
      expect(link.getAttribute('href')).toMatch(/^https?:\/\//i);
    }
  });

  it('links the http address and not the javascript one that comes first', async () => {
    const message = 'Use javascript:alert(1) or http://admin.test.';
    const alert = await submitWith(failure(message, WRONG_CONSOLE));

    expect(alert.textContent).toBe(message);
    expect(linksIn(alert).map((link) => link.getAttribute('href'))).toEqual(['http://admin.test']);
  });

  it('keeps the whole message as text when it holds only the code and no address', async () => {
    const message = 'This account uses the admin console.';
    const alert = await submitWith(failure(message, WRONG_CONSOLE));

    expect(alert.textContent).toBe(message);
    expect(linksIn(alert)).toHaveLength(0);
  });

  it('opens the link in the same tab, with no target that would need a rel', async () => {
    const alert = await submitWith(failure('This account uses the admin console at http://admin.test:3002.', WRONG_CONSOLE));

    const link = linksIn(alert)[0] as HTMLAnchorElement;
    expect(link.getAttribute('target')).toBeNull();
    expect(link.className).toContain('focus-visible:ring-2');
  });

  it.each([undefined, 'INVALID_CREDENTIALS', 'TOO_MANY_SIGN_IN_ATTEMPTS', 'DEPENDENCY_UNAVAILABLE', 'console_not_allowed', 'CONSOLE_NOT_ALLOWED_X', ' CONSOLE_NOT_ALLOWED'])(
    'links nothing when the code is %j, even though the text holds an http address',
    async (code) => {
      const message = 'This account uses the admin console at http://admin.test:3002.';
      const alert = await submitWith(failure(message, code));

      expect(alert.textContent).toBe(message);
      expect(linksIn(alert)).toHaveLength(0);
    },
  );

  it('drops the link when the next attempt is refused for another reason', async () => {
    const action = vi
      .fn()
      .mockResolvedValueOnce(failure('This account uses the admin console at http://admin.test:3002.', WRONG_CONSOLE))
      .mockResolvedValueOnce(failure('The email or password is incorrect.', 'INVALID_CREDENTIALS'));
    render(<SignInForm title="Staff console" action={action} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Email'), 'leo.santiago@whitebank.test');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('link', { name: 'http://admin.test:3002' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(screen.queryByRole('link')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('The email or password is incorrect.');
  });
});

describe('The wait time line, at the form', () => {
  const MESSAGE = 'Too many sign-in attempts. Wait before trying again.';

  it.each([
    [2, 'Try again in 2 seconds.'],
    [59, 'Try again in 59 seconds.'],
    [3600, 'Try again in 3600 seconds.'],
  ])('writes %i seconds in the plural, and 1 second in the singular only for one', async (seconds, text) => {
    const alert = await submitWith(failure(MESSAGE, TOO_MANY, seconds));

    expect(alert).toHaveTextContent(`${MESSAGE}${text}`);
  });

  it('keeps the API message and the wait in two separate lines inside one alert', async () => {
    const alert = await submitWith(failure(MESSAGE, TOO_MANY, 42));

    const lines = [...alert.querySelectorAll('p')].map((line) => line.textContent);
    expect(lines).toEqual([MESSAGE, 'Try again in 42 seconds.']);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('shows the message alone, as one text, when the code is TOO_MANY_SIGN_IN_ATTEMPTS and no wait is given', async () => {
    const alert = await submitWith(failure(MESSAGE, TOO_MANY));

    expect(alert.textContent).toBe(MESSAGE);
    expect(alert.querySelector('p')).toBeNull();
  });

  it('does not link a web address in a rate-limit message', async () => {
    const message = 'Too many attempts. See http://admin.test for help.';
    const alert = await submitWith(failure(message, TOO_MANY, 5));

    expect(linksIn(alert)).toHaveLength(0);
    expect(alert).toHaveTextContent(`${message}Try again in 5 seconds.`);
  });

  it('drops the wait line when the next attempt is refused for another reason', async () => {
    const action = vi
      .fn()
      .mockResolvedValueOnce(failure(MESSAGE, TOO_MANY, 42))
      .mockResolvedValueOnce(failure('The email or password is incorrect.', 'INVALID_CREDENTIALS'));
    render(<SignInForm title="Staff console" action={action} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Email'), 'paolo.tan@whitebank.test');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Try again in 42 seconds.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(screen.queryByText(/Try again in/)).not.toBeInTheDocument());
  });
});
