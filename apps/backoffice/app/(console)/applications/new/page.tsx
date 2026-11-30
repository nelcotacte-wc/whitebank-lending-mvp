import { Role, ROLE_LABELS } from '@whitebank-lending-mvp/core/api';
import { ApplicationForm, Button, INITIAL_APPLICATION_FORM_STATE, LINK_CLASS, PageHeader, SimulatedBadge } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import { ApiProblem, getApplicationFormOptions } from '@/lib/api-client';
import { loadConsoleHome } from '@/lib/console-home';
import { loadOrProblem } from '@/lib/load-or-problem';
import { problemView } from '../../problem-view';
import { submitApplicationAction } from './actions';

/** Only the loan officer gets the form; the API answers 403 for every other role. */
export default async function NewApplicationPage() {
  const [result, home] = await Promise.all([loadOrProblem(getApplicationFormOptions), loadConsoleHome()]);
  if (result instanceof ApiProblem) {
    return problemView(result, '/applications/new');
  }

  // The header names the signed-in user; if the session read is refused the role label alone stands in.
  const contextLine = home instanceof ApiProblem ? ROLE_LABELS[Role.LoanOfficer] : `${ROLE_LABELS[home.user.role]} · ${home.user.displayName}`;

  // One key per rendered form: a double click or a retry after a network error sends the same key.
  const idempotencyKey = crypto.randomUUID();
  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 p-4 sm:p-8 md:p-0">
      <PageHeader
        contextLine={contextLine}
        title="New application"
        back={
          <Link href="/cases" className={LINK_CLASS}>
            <span aria-hidden="true" className="mr-1.5">←</span>
            Back to cases
          </Link>
        }
      />
      <div className="flex flex-wrap items-start gap-6">
        <ApplicationForm
          options={result}
          idempotencyKey={idempotencyKey}
          action={submitApplicationAction}
          initialState={INITIAL_APPLICATION_FORM_STATE}
        />
        <aside
          aria-labelledby="after-submit-heading"
          className="flex w-full min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-5 md:w-80"
        >
          <h2 id="after-submit-heading" className="font-display text-[17px] font-semibold">
            After you submit
          </h2>
          <ol className="flex list-decimal flex-col gap-2 pl-[18px] text-sm leading-normal">
            <li>Policy rules run first, then the score.</li>
            <li>The case is auto-approved, referred for review or auto-declined, with readable reasons.</li>
            <li>You land on the new case to take the next step.</li>
          </ol>
          <div className="flex items-start gap-2 border-t border-border pt-3 text-[13px] leading-snug text-muted-foreground">
            <SimulatedBadge className="shrink-0" />
            Credit bureau and KYC/AML answers come from simulated services.
          </div>
        </aside>
      </div>
      {/* Cancel is a link, not a submit: it leaves for the list and creates nothing. */}
      <Button asChild variant="default" className="self-start">
        <Link href="/cases">Cancel</Link>
      </Button>
    </main>
  );
}
