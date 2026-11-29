import { ApplicationForm, INITIAL_APPLICATION_FORM_STATE, PrototypeLabel } from '@whitebank-lending-mvp/ui';
import { ApiProblem, getApplicationFormOptions } from '@/lib/api-client';
import { loadOrProblem } from '@/lib/load-or-problem';
import { problemView } from '../../problem-view';
import { submitApplicationAction } from './actions';

/** Only the loan officer gets the form; the API answers 403 for every other role. */
export default async function NewApplicationPage() {
  const result = await loadOrProblem(getApplicationFormOptions);
  if (result instanceof ApiProblem) {
    return problemView(result, '/applications/new');
  }

  // One key per rendered form: a double click or a retry after a network error sends the same key.
  const idempotencyKey = crypto.randomUUID();
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 sm:p-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-semibold">New application</h1>
        <PrototypeLabel />
      </div>
      <ApplicationForm
        options={result}
        idempotencyKey={idempotencyKey}
        action={submitApplicationAction}
        initialState={INITIAL_APPLICATION_FORM_STATE}
      />
    </main>
  );
}
