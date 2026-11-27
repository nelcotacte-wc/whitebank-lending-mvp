import type { ConsoleHome } from '@whitebank-lending-mvp/core/api';
import { consoleTitle } from '../console-title';
import { Button } from '../primitives/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../primitives/card';
import { PrototypeLabel } from './prototype-label';
import { RoleLabel } from './role-label';

export interface LandingViewProps {
  readonly home: ConsoleHome;
  /** A Server Action that ends the session and redirects to the sign-in page. */
  readonly signOutAction: () => Promise<void>;
}

export function LandingView({ home, signOutAction }: LandingViewProps) {
  const title = consoleTitle(home.console);
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <div className="mt-2">
            <PrototypeLabel />
          </div>
          <p className="mt-2 break-words text-lg">
            Signed in as <strong className="font-semibold">{home.user.displayName}</strong>
          </p>
          <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
            Role <RoleLabel role={home.user.role} />
          </p>
        </div>
        <form action={signOutAction}>
          <Button type="submit" variant="outline">
            Sign out
          </Button>
        </form>
      </header>

      <Card>
        <CardHeader>
          <CardTitle id="upcoming-heading">Coming in later items</CardTitle>
          <CardDescription>These features are planned. None of them can be used yet.</CardDescription>
        </CardHeader>
        <CardContent>
          {home.upcoming.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing is planned for this console yet.</p>
          ) : (
            // role="list" keeps the list semantics that Safari drops when list styling is removed.
            <ul role="list" aria-labelledby="upcoming-heading" className="flex flex-col divide-y divide-border">
              {home.upcoming.map((feature) => (
                <li key={feature.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                  <span className="min-w-0 break-words font-medium">{feature.label}</span>
                  <span className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span>Not built yet</span>
                    <span aria-hidden="true">·</span>
                    <span>{feature.item}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Prototype. The credit bureau, KYC/AML, core banking, e-signature and disbursement services will be simulated;
        nothing here connects to a real provider.
      </p>
    </main>
  );
}
