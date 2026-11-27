import { type ApplicationSummary, Role } from '@whitebank-lending-mvp/core/api';
import { Button, Card, CardContent, Money, PrototypeLabel, StatusPill } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import { NO_VALUE } from '../no-value';
import { LINK_CLASS } from '../problem-view';

export interface CaseListViewProps {
  readonly cases: readonly ApplicationSummary[];
  /** The signed-in role. It only words the empty state and offers "New application"; the API decided what is listed. */
  readonly role: Role;
}

const EMPTY_STATE: Readonly<Record<Role, string>> = {
  loan_officer: 'No applications yet. Start one with "New application".',
  approver: 'There are no cases to show. Cases reach approvers once a loan officer recommends them.',
  loan_operations: 'There are no cases to show. Cases reach loan operations from offer acceptance.',
  loan_operations_supervisor: 'There are no cases to show. Cases reach loan operations from offer acceptance.',
  tenant_admin: 'There are no cases to show for this role.',
};

/** Newest first, whatever order the API used. */
function newestFirst(cases: readonly ApplicationSummary[]): readonly ApplicationSummary[] {
  return [...cases].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

function Reference({ item }: { readonly item: ApplicationSummary }) {
  return (
    <Link href={`/cases/${item.id}`} className={LINK_CLASS}>
      {item.reference}
    </Link>
  );
}

/** The case list: a table from 768 px up and stacked cards below it. Both show the same fields. */
export function CaseListView({ cases, role }: CaseListViewProps) {
  const rows = newestFirst(cases);
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">Cases</h1>
          <PrototypeLabel />
          <Link href="/" className={LINK_CLASS}>
            Back to the console home
          </Link>
        </div>
        {role === Role.LoanOfficer ? (
          <Button asChild>
            <Link href="/applications/new">New application</Link>
          </Button>
        ) : null}
      </header>

      {rows.length === 0 ? (
        <Card>
          <CardContent className="p-4 sm:p-6">
            <p role="status">{EMPTY_STATE[role]}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <table className="hidden w-full border-collapse text-left text-sm md:table">
            <caption className="sr-only">Cases, newest first</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="py-2 pr-3 font-medium">Reference</th>
                <th scope="col" className="py-2 pr-3 font-medium">Applicant</th>
                <th scope="col" className="py-2 pr-3 font-medium">Amount and tenor</th>
                <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                <th scope="col" className="py-2 pr-3 font-medium">Grade</th>
                <th scope="col" className="py-2 font-medium">First reason</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id} className="border-b border-border align-top">
                  <td className="py-2 pr-3"><Reference item={item} /></td>
                  <td className="break-words py-2 pr-3">{item.applicantName}</td>
                  <td className="py-2 pr-3">
                    <Money amount={item.amount} /> over {item.tenorMonths} months
                  </td>
                  <td className="py-2 pr-3"><StatusPill status={item.status} /></td>
                  <td className="py-2 pr-3">{item.grade ?? NO_VALUE}</td>
                  <td className="break-words py-2">{item.firstReason ?? NO_VALUE}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul aria-label="Cases, newest first" role="list" className="flex flex-col gap-3 md:hidden">
            {rows.map((item) => (
              <li key={item.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-card-foreground">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Reference item={item} />
                  <StatusPill status={item.status} />
                </div>
                <p className="break-words font-medium">{item.applicantName}</p>
                <p className="text-sm">
                  <Money amount={item.amount} /> over {item.tenorMonths} months
                </p>
                <p className="text-sm">Grade {item.grade ?? NO_VALUE}</p>
                {item.firstReason ? <p className="break-words text-sm text-muted-foreground">{item.firstReason}</p> : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
