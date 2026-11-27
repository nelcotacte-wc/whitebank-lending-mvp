import { consoleTitle, SignInForm, sessionEndMessage } from '@whitebank-lending-mvp/ui';
import { Console } from '@whitebank-lending-mvp/core/api';
import { signInAction } from './actions';

interface SignInPageProps {
  readonly searchParams: Promise<{ readonly reason?: string | string[] }>;
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const { reason } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <SignInForm title={consoleTitle(Console.Backoffice)} action={signInAction} notice={sessionEndMessage(reason)} />
    </main>
  );
}
