import { API_V1_BASE_PATH, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
const jar = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    get: (name: string) => (values.has(name) ? { name, value: values.get(name) } : undefined),
    set: vi.fn((name: string, value: string) => void values.set(name, value)),
    delete: (name: string) => void values.delete(name),
  };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(jar) }));

import { SignInForm } from '@whitebank-lending-mvp/ui';
import { signInAction } from '@/app/sign-in/actions';

const fetchMock = vi.fn<typeof fetch>();

const DETAIL = 'This account cannot use the staff console. Use the admin console instead.';

beforeEach(() => {
  jar.values.clear();
  jar.set.mockClear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api.test:3000');
});

describe('a tenant administrator signs in to the staff console (role-access: Tenant administrator tries the staff console (staff-sign-in))', () => {
  it('sees the API message pointing to the admin console and no session cookie is set', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ type: '/p', title: 'Wrong console', status: 403, detail: DETAIL, instance: '/x', code: ProblemCode.ConsoleNotAllowed, requestId: 'r-1' }),
        { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );
    render(<SignInForm title="Staff console" action={signInAction} />);

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'leo.santiago@whitebank.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'synthetic-demo-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(DETAIL);
    expect(screen.getByRole('alert')).toHaveTextContent('admin console');
    expect(jar.set).not.toHaveBeenCalled();
    expect(jar.values.size).toBe(0);
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('asks the API for this console only', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: 403, code: ProblemCode.ConsoleNotAllowed, detail: DETAIL }), { status: 403 }));

    await signInAction({ email: 'leo.santiago@whitebank.test', password: 'synthetic-demo-password' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/auth/sign-in`);
    expect(JSON.parse(init.body as string)).toMatchObject({ console: 'backoffice' });
  });
});
