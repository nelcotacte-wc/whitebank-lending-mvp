import { BrandMark, consoleTitle, SignInForm, SimulationStatement, sessionEndMessage } from '@whitebank-lending-mvp/ui';
import { Console } from '@whitebank-lending-mvp/core/api';
import { redirect } from 'next/navigation';
import { ApiProblem } from '@/lib/api-client';
import { loadConsoleHome } from '@/lib/console-home';
import { readSessionToken } from '@/lib/session-cookie';
import { signInAction } from './actions';

interface SignInPageProps {
  readonly searchParams: Promise<{ readonly reason?: string | string[] }>;
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const { reason } = await searchParams;
  // A browser with a session cookie asks the API whether it still holds: the cookie alone is never trusted, so an
  // expired or other-console cookie shows the form instead of looping. With no cookie there is no API call.
  if ((await readSessionToken()) !== undefined && !((await loadConsoleHome()) instanceof ApiProblem)) {
    redirect('/');
  }
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-6 sm:px-10 sm:py-16">
      <div className="flex w-full max-w-[440px] flex-col gap-5">
        <div className="flex items-center gap-2.5">
          <BrandMark className="size-8 text-base" />
          <span className="font-display text-lg font-bold">WhiteBank</span>
        </div>
        <SignInForm title={consoleTitle(Console.Admin)} action={signInAction} accountLabel="admin" notice={sessionEndMessage(reason)} />
        <SimulationStatement />
      </div>
    </main>
  );
}
