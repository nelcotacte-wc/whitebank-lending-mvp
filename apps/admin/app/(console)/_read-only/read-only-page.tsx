import { HTTP_STATUS, ROLE_LABELS } from '@whitebank-lending-mvp/core/api';
import { ErrorView, NotAllowedView, PageHeader, sessionEndReasonFor, TonePill } from '@whitebank-lending-mvp/ui';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { ApiProblem } from '@/lib/api-client';
import { loadConsoleHome } from '@/lib/console-home';

/** The label both read-only admin pages carry beside their heading: words, in a neutral pill. */
export function ReadOnlyLabel() {
  return <TonePill tone="neutral">Read only</TonePill>;
}

async function load<Value>(read: () => Promise<Value>): Promise<Value | ApiProblem> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ApiProblem) {
      return error;
    }
    throw error;
  }
}

function problemView(problem: ApiProblem, path: string) {
  return problem.status === HTTP_STATUS.Forbidden ? (
    <NotAllowedView detail={problem.detail} />
  ) : (
    <ErrorView detail={problem.detail} requestId={problem.requestId} retryHref={path} />
  );
}

export interface ReadOnlyPageOptions<Data> {
  readonly title: string;
  /** Where "Try again" goes after a failure. */
  readonly path: string;
  readonly read: () => Promise<Data>;
  readonly render: (data: Data) => ReactNode;
}

/**
 * A read-only admin page: the shared header with the "Read only" label, then what `render` draws from the API's answer.
 * The API decides what this user may see; a 401 sends the user to sign in again, a 403 says the role is not allowed,
 * and any other failure shows the API's own message, with none of the page's data.
 */
export async function ReadOnlyPage<Data>({ title, path, read, render }: ReadOnlyPageOptions<Data>) {
  const [home, data] = await Promise.all([loadConsoleHome(), load(read)]);
  for (const result of [home, data]) {
    if (result instanceof ApiProblem && result.status === HTTP_STATUS.Unauthorized) {
      redirect(`/session/end?reason=${sessionEndReasonFor(result.code)}`);
    }
  }
  if (home instanceof ApiProblem) {
    return problemView(home, path);
  }
  if (data instanceof ApiProblem) {
    return problemView(data, path);
  }
  return (
    <main className="flex w-full flex-col gap-6">
      <PageHeader contextLine={`${ROLE_LABELS[home.user.role]} · ${home.user.displayName}`} title={title} titleAccessory={<ReadOnlyLabel />} />
      {render(data)}
    </main>
  );
}
