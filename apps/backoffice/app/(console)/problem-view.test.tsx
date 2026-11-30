import { HTTP_STATUS, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';
import { joelReferredCase } from '@/test-support/application-fixtures';

// console-ux "Error pages offer a way back": the staff console's refusal views for every status, on the case route
// and elsewhere, and "Case not found" never offering "Try again".

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('./applications/new/actions', () => ({ submitApplicationAction: vi.fn() }));
vi.mock('./cases/[id]/actions', () => ({
  recommendAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
  submitBookingAction: vi.fn(),
  checkBookingAction: vi.fn(),
  retryBookingAction: vi.fn(),
  retryDisbursementAction: vi.fn(),
}));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const { withListPage } = await import('../../test-support/list-page-double');
  return withListPage({
  ...(await importOriginal<typeof ApiClient>()),
  getApplication: vi.fn(),
  getDecisionReplay: vi.fn(),
  getConsoleHome: vi.fn(),
  listApplications: vi.fn(),
  listBookingExceptions: vi.fn(),
  getApplicationFormOptions: vi.fn(),
  });
});

import {
  ApiProblem,
  getApplication,
  getApplicationFormOptions,
  getConsoleHome,
  getDecisionReplay,
  listApplications,
  listBookingExceptions,
} from '@/lib/api-client';
import NewApplicationPage from './applications/new/page';
import CasePage from './cases/[id]/page';
import CasesPage from './cases/page';
import { problemView } from './problem-view';

const CASE_ID = '9f000000-0000-4000-8000-000000001002';

beforeEach(() => {
  nav.redirect.mockClear();
  vi.mocked(getApplication).mockReset();
  vi.mocked(getDecisionReplay).mockReset();
  vi.mocked(getConsoleHome).mockReset();
  vi.mocked(listApplications).mockReset();
  vi.mocked(listBookingExceptions).mockReset();
  vi.mocked(getApplicationFormOptions).mockReset();
});
afterEach(cleanup);

describe('A refused page has a way back to the cases', () => {
  it.each([ProblemCode.RoleNotAllowed, ProblemCode.ConsoleNotAllowed, ProblemCode.AuthorityExceeded])(
    'offers only "Back to cases" for a 403 %s, on the case route and off it',
    (code) => {
      for (const caseRoute of [true, false]) {
        render(problemView(new ApiProblem(HTTP_STATUS.Forbidden, code, 'Your role (Approver) cannot open this.'), '/cases/x', { caseRoute }));

        expect(screen.getByRole('heading', { level: 1, name: 'You are not allowed to open this page' })).toBeVisible();
        expect(screen.getAllByRole('link')).toHaveLength(1);
        expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
        expect(screen.queryByRole('link', { name: /sign-in/i })).not.toBeInTheDocument();
        cleanup();
      }
    },
  );

  it('keeps the API explanation of a refusal as text, even when it holds markup', () => {
    const detail = '<img src=x onerror=alert(1)> Your role (Approver) cannot open this.';
    const { container } = render(problemView(new ApiProblem(HTTP_STATUS.Forbidden, ProblemCode.RoleNotAllowed, detail), '/cases/x'));

    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(detail);
  });

  it('offers "Back to cases" when the cases list itself is refused', async () => {
    vi.mocked(getConsoleHome).mockResolvedValue({ user: { id: 'u', displayName: 'Synthetic', role: 'approver' }, console: 'backoffice', available: [], upcoming: [] });
    vi.mocked(listApplications).mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Your role cannot list cases.'));

    render(await CasesPage());

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
  });

  it('offers "Back to cases" when the new application form is refused to a role that may not file one', async () => {
    vi.mocked(getApplicationFormOptions).mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Your role (Approver) cannot file an application.'));

    render(await NewApplicationPage());

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByRole('link', { name: 'Back to sign-in' })).not.toBeInTheDocument();
  });
});

describe('An unexpected failure offers both ways forward (console-ux: Unexpected error has two ways forward)', () => {
  const HOME = { user: { id: 'u', displayName: 'Synthetic', role: 'loan_officer' as const }, console: 'backoffice' as const, available: [], upcoming: [] };
  const refusals = [
    [HTTP_STATUS.InternalServerError, ProblemCode.InternalError],
    [HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable],
  ] as const;

  function expectBothWays(retryHref: string): void {
    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', retryHref);
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
  }

  it.each(refusals)('on a case page for a %i %s', async (status, code) => {
    vi.mocked(getApplication).mockRejectedValue(new ApiProblem(status, code, 'Try again shortly.'));
    vi.mocked(getDecisionReplay).mockRejectedValue(new ApiProblem(status, code, 'Try again shortly.'));
    vi.mocked(getConsoleHome).mockResolvedValue(HOME);

    render(await CasePage({ params: Promise.resolve({ id: CASE_ID }), searchParams: Promise.resolve({}) }));

    expectBothWays(`/cases/${CASE_ID}`);
  });

  it.each(refusals)('on the case list for a %i %s', async (status, code) => {
    vi.mocked(listApplications).mockRejectedValue(new ApiProblem(status, code, 'Try again shortly.'));
    vi.mocked(getConsoleHome).mockResolvedValue(HOME);

    render(await CasesPage());

    expectBothWays('/cases');
  });

  it.each(refusals)('on New application for a %i %s', async (status, code) => {
    vi.mocked(getApplicationFormOptions).mockRejectedValue(new ApiProblem(status, code, 'Try again shortly.'));

    render(await NewApplicationPage());

    expectBothWays('/applications/new');
  });
});

describe('Case not found only for a missing case', () => {
  it('shows "Case not found" with "Back to cases" and no retry for a 404 on the case route', () => {
    render(problemView(new ApiProblem(HTTP_STATUS.NotFound, ProblemCode.NotFound, 'No case has that address.', { requestId: 'req-9' }), '/cases/x', { caseRoute: true }));

    expect(screen.getByRole('heading', { level: 1, name: 'Case not found' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('No case has that address.');
    expect(screen.getByText('req-9')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });

  it('shows no request id line when the API gave none', () => {
    render(problemView(new ApiProblem(HTTP_STATUS.NotFound, ProblemCode.NotFound, 'No case has that address.'), '/cases/x', { caseRoute: true }));

    expect(screen.queryByText(/Request id/)).not.toBeInTheDocument();
  });

  it('keeps "Something went wrong" with "Try again" for a 404 that is not on the case route', () => {
    render(problemView(new ApiProblem(HTTP_STATUS.NotFound, ProblemCode.NotFound, 'Not found.'), '/cases'));

    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByText('Case not found')).not.toBeInTheDocument();
  });

  it.each([
    [HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable],
    [HTTP_STATUS.InternalServerError, ProblemCode.InternalError],
    [HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate],
    [HTTP_STATUS.UnprocessableEntity, ProblemCode.ValidationFailed],
    [HTTP_STATUS.TooManyRequests, ProblemCode.InternalError],
  ])('offers "Try again" and "Back to cases" for a %i %s on the case route', (status, code) => {
    render(problemView(new ApiProblem(status, code, 'Try again shortly.'), '/cases/abc', { caseRoute: true }));

    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/cases/abc');
    expect(screen.queryByText('Case not found')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
  });

  it('ends the session for a 401, whatever the route, and renders nothing', () => {
    for (const caseRoute of [true, false]) {
      expect(() => problemView(new ApiProblem(HTTP_STATUS.Unauthorized, ProblemCode.SessionExpired, 'Expired.'), '/cases/x', { caseRoute })).toThrow(
        nav.RedirectSignal,
      );
    }
    expect(nav.redirect).toHaveBeenCalledWith('/session/end?reason=expired');
  });
});

describe('The case page for a missing or unreadable case', () => {
  it('shows "Case not found" for a 404 on the case, and never calls the replay', async () => {
    vi.mocked(getApplication).mockRejectedValue(new ApiProblem(404, ProblemCode.NotFound, 'No case has that address.'));

    render(await CasePage({ params: Promise.resolve({ id: 'does-not-exist' }), searchParams: Promise.resolve({ replay: '1' }) }));

    expect(screen.getByRole('heading', { level: 1, name: 'Case not found' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
    expect(getDecisionReplay).not.toHaveBeenCalled();
  });

  it('keeps the case on the page and does not say "Case not found" when only the replay answers 404', async () => {
    vi.mocked(getApplication).mockResolvedValue(joelReferredCase());
    vi.mocked(getDecisionReplay).mockRejectedValue(new ApiProblem(404, ProblemCode.NotFound, 'No decision record to replay.'));

    render(await CasePage({ params: Promise.resolve({ id: CASE_ID }), searchParams: Promise.resolve({ replay: '1' }) }));

    expect(screen.getByRole('heading', { level: 1, name: 'APP-1002' })).toBeVisible();
    expect(screen.queryByText('Case not found')).not.toBeInTheDocument();
    expect(screen.getByText(/No decision record to replay\./)).toBeVisible();
  });

  it('shows "Try again" to the same case address for a 503, with the id percent-encoded', async () => {
    vi.mocked(getApplication).mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));

    render(await CasePage({ params: Promise.resolve({ id: 'a b/c' }), searchParams: Promise.resolve({}) }));

    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/cases/a%20b%2Fc');
    expect(screen.queryByText('Case not found')).not.toBeInTheDocument();
  });

  it('offers "Back to cases" for a 403 even when the address is odd', async () => {
    vi.mocked(getApplication).mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Your role (Approver) cannot open this case.'));

    render(await CasePage({ params: Promise.resolve({ id: '../../etc/passwd' }), searchParams: Promise.resolve({}) }));

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

describe('console-ux: Unexpected error has two ways forward', () => {
  it('offers "Try again" and "Back to cases" for an unexpected error', async () => {
    const { default: ConsoleError } = await import('./error');
    const retry = vi.fn();
    render(<ConsoleError error={new Error('boom')} retry={retry} />);

    screen.getByRole('button', { name: 'Try again' }).click();
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
  });
});

describe('console-ux: Refused case has a way back / Unknown case', () => {
  it('keeps "Back to cases" for a signed-in refusal on the case route', () => {
    render(problemView(new ApiProblem(HTTP_STATUS.Forbidden, ProblemCode.RoleNotAllowed, 'Not yours.'), '/cases/x', { caseRoute: true }));

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
  });

  it('says "Case not found" with "Back to cases" and no "Try again" for an unknown case', () => {
    render(problemView(new ApiProblem(HTTP_STATUS.NotFound, ProblemCode.NotFound, 'No case.'), '/cases/x', { caseRoute: true }));

    expect(screen.getByRole('heading', { name: 'Case not found' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByText('Try again')).not.toBeInTheDocument();
  });
});
