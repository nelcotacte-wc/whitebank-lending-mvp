import { Alert } from '../primitives/alert';
import { Button } from '../primitives/button';
import { Card, CardContent, CardHeader } from '../primitives/card';

export interface NotAllowedViewProps {
  /** The API's user-facing message. It names the user's role. */
  readonly detail: string;
  /** Where "Back to sign-in" goes. */
  readonly signInHref?: string;
}

/** Shown when the API refuses a page's data for the signed-in role. It carries no page data. */
export function NotAllowedView({ detail, signInHref = '/sign-in' }: NotAllowedViewProps) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-4 sm:p-8">
      <Card>
        <CardHeader>
          <h1 className="text-xl font-semibold leading-tight">You are not allowed to open this page</h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Alert variant="destructive">{detail}</Alert>
          <Button asChild variant="outline">
            <a href={signInHref}>Back to sign-in</a>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
