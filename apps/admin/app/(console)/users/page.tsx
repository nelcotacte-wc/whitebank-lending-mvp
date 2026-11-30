import { type AdminUserView, CONSOLE_LABELS, ROLE_LABELS } from '@whitebank-lending-mvp/core/api';
import { DataTable, type DataTableColumn, EmptyState, Money, TonePill } from '@whitebank-lending-mvp/ui';
import { getUsers } from '@/lib/api-client';
import { ReadOnlyPage } from '../_read-only/read-only-page';

/** The consoles in the order the page groups them: staff first, then admin. */
const GROUP_ORDER = ['backoffice', 'admin'] as const;

function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Authority({ user }: { readonly user: AdminUserView }) {
  if (user.authority === null) {
    return <span className="text-muted-foreground">Not an approver</span>;
  }
  return (
    <span className="flex flex-col">
      <span className="font-semibold">
        Up to <Money amount={user.authority.maxAmount} />
      </span>
      <span className="text-sm text-muted-foreground">grades {user.authority.grades.join(', ')}</span>
    </span>
  );
}

function StatusLabel({ user }: { readonly user: AdminUserView }) {
  return <TonePill tone={user.isActive ? 'positive' : 'attention'}>{user.isActive ? 'Active' : 'Inactive'}</TonePill>;
}

function NameAndEmail({ user }: { readonly user: AdminUserView }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="font-semibold">{user.displayName}</span>
      <span className="break-words text-sm text-muted-foreground">{user.email}</span>
    </span>
  );
}

/** Fixed widths, so the columns line up from one console's table to the next. */
const COLUMNS: readonly DataTableColumn<AdminUserView>[] = [
  { key: 'name', label: 'Name', width: '34%', render: (user) => <NameAndEmail user={user} /> },
  { key: 'role', label: 'Role', width: '26%', render: (user) => ROLE_LABELS[user.role] },
  { key: 'status', label: 'Status', width: '9rem', render: (user) => <StatusLabel user={user} /> },
  { key: 'authority', label: 'Authority', render: (user) => <Authority user={user} /> },
];

/** A phone card: name and status on top, the email, the role, then the authority under a rule. */
function UserCard({ user }: { readonly user: AdminUserView }) {
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 font-semibold">{user.displayName}</span>
        <StatusLabel user={user} />
      </div>
      <span className="break-words text-sm text-muted-foreground">{user.email}</span>
      <span className="self-start rounded-md bg-muted px-2 py-0.5 text-sm font-medium">{ROLE_LABELS[user.role]}</span>
      <div className="flex flex-col gap-0.5 border-t border-border pt-2 text-sm">
        <span className="text-xs text-muted-foreground">Authority</span>
        {user.authority === null ? (
          <span className="text-muted-foreground">Not an approver</span>
        ) : (
          <span>
            <span className="font-semibold">
              Up to <Money amount={user.authority.maxAmount} />
            </span>{' '}
            · grades {user.authority.grades.join(', ')}
          </span>
        )}
      </div>
    </>
  );
}

function GroupHeading({ console: consoleName, count }: { readonly console: AdminUserView['console']; readonly count: number }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-bold">
      {capitalised(CONSOLE_LABELS[consoleName])}
      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground">{count}</span>
    </h2>
  );
}

/** Who can sign in and what each role may do, grouped by console. Read only: there is nothing here that changes a user. */
export default function UsersPage() {
  return (
    <ReadOnlyPage
      title="Users and roles"
      path="/users"
      read={getUsers}
      render={({ users }) => {
        if (users.length === 0) {
          return <EmptyState>There are no staff users in this tenant.</EmptyState>;
        }
        return (
          <div className="flex flex-col gap-6">
            {GROUP_ORDER.map((consoleName) => {
              const group = users.filter((user) => user.console === consoleName);
              if (group.length === 0) {
                return null;
              }
              return (
                <section key={consoleName} className="flex flex-col gap-3">
                  <GroupHeading console={consoleName} count={group.length} />
                  <DataTable
                    columns={COLUMNS}
                    rows={group}
                    caption={`${capitalised(CONSOLE_LABELS[consoleName])} users, by name`}
                    rowKey={(user) => user.id}
                    renderCard={(user) => <UserCard user={user} />}
                  />
                </section>
              );
            })}
          </div>
        );
      }}
    />
  );
}
