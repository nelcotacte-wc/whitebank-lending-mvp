# Simulated core banking and disbursement

The simulated core banking service opens a loan account and its repayment schedule.
The simulated disbursement service pays an amount against that account. Both are
simulations inside the API. They hold their own records in the `core_sim` schema, and
they never contact a real core banking system, payment system, bank, vendor sandbox or
free trial. Every result says so: it carries `simulated: true`, a `provider` name
("Simulated core banking" or "Simulated disbursement") and a `reference`.

The services and their ports are built in slice 4a (AIM-7 and AIM-8). The lending side calls
them from the booking flow in slice 4b: booking submit and check, booking and payout retries,
the case page and the booking exceptions list (see the booking section of the README).
The tenant administrator switches the fault modes from the admin console while the API
runs, unless the simulation controls are off (see [Fault modes](#fault-modes) and
[Removing the simulation controls](#removing-the-simulation-controls)).

## What the services do and do not do

They do:
- calculate the repayment schedule for a loan, exactly, using the rule in ADR-001
  (see [The schedule rule](#the-schedule-rule));
- store the loan account and its schedule lines in one step, or store nothing;
- return an account by tenant and account number, with its schedule in instalment order;
- record one disbursement against an account, for the amount given;
- replay a result when the same request comes again with the same idempotency key;
- refuse requests that break a rule, and say which rule, without storing anything.

They do not:
- decide whether to lend, or check any borrower, identity or bank record;
- move money, post to a ledger or hold a balance;
- take repayments, apply payments or change a schedule after it is stored;
- decide net or gross proceeds: the disbursement pays the amount it is given (assumption 4a-4);
- split a disbursement or pay one loan in parts (assumption 4a-3);
- send notices, statements or disclosures;
- enforce who may ask: the callers, in 4b, enforce roles and maker-checker.

No account exists until a create request makes one. The `core_sim` schema has no seed.

## Where the code lives

| Part | Location |
|---|---|
| Ports, results, rejection and unavailable errors | `packages/contracts/src/` |
| Migration that creates `core_sim` | `packages/base/src/migrations/1796083200000-AddCoreSimSchema.ts` |
| Core banking adapter and schedule calculation | `apps/api/src/adapters/core-banking/` |
| Disbursement adapter | `apps/api/src/adapters/disbursement/` |
| Shared ledger entity, request fingerprint, module and `CORE_SIM_ENTITIES` | `apps/api/src/adapters/core-sim/` |
| Entities for the four tables | `apps/api/src/adapters/core-banking/`, `disbursement/` and `core-sim/processed-key.entity.ts` |
| Fault modes | `apps/api/src/adapters/simulated-service-faults.ts` and `simulated-fault.ts` |
| Runtime mode switch, its record and the admin endpoints | `apps/api/src/simulated-services/` and `packages/base/src/simulated-service-modes/` |
| Start-up configuration | `apps/api/src/config/app-config.ts` |

## The ports

Both ports are in `packages/contracts`, with no framework or money library in them.
Amounts and rates are decimal strings, such as `"120000.00"` and `"1.6000"`. The
adapters are called in process through their injection tokens, `CORE_BANKING_PORT` and
`DISBURSEMENT_PORT`.

- `CoreBankingPort`
  - `createLoanAccount(request, options?)`: takes a tenant, an idempotency key, an
    external reference and a borrower reference (each opaque to the core; see
    [References](#references)), a principal, a tenor in months, a monthly add-on rate
    and a processing fee rate. Returns the account number, the terms, interest, total
    of payments, processing fee, value and maturity dates, `createdAt` and the full
    schedule.
  - `quote(request, options?)`: takes a principal, a tenor in months, a monthly add-on rate
    and a processing fee rate. It needs no tenant, idempotency key or references. Returns
    the terms, interest, total of payments, processing fee, value and maturity dates, the
    full schedule and a quote reference (see [Quotes](#quotes)).
  - `findLoanAccount({ tenantId, accountNumber }, options?)`: returns the account with
    its schedule lines, or `null` for an unknown account number or another tenant's
    account. A tenant that is not a UUID, or an account number that is not a valid
    reference, also gets `null`.
- `DisbursementPort`
  - `disburse(request, options?)`: takes a tenant, an idempotency key, an account number,
    an amount and a destination account: a synthetic settlement account of 10 to 16 digits.
    The destination is part of the request's identity. Returns the reference, the account
    number, the amount, the destination as sent and `disbursedAt`.

`options.signal` is the caller's abort signal. The simulated services have no timeout of
their own. The lending side passes a deadline on every call: each call through the core and
disbursement ports (the offer quote, the booking, the payout and the loan account read) goes
through `callWithDeadline` with `SIM_SERVICE_TIMEOUT_MS` (default 3000). When the deadline
passes, the caller aborts the signal and maps the call to "unavailable, cause timeout".

### References

Account numbers and the external and borrower references are 1 to 64 visible ASCII
characters, with no spaces or control characters. An invalid account number on a read
gives no account (`null`). On a disbursement it is refused with `INVALID_REQUEST`,
naming `accountNumber`.

### Rejections

A rejection means the service answered no, so retrying the same request will not help.
It is thrown as `ServiceRejectedError`, with `service`, `code` and `details`. `details`
holds only field names (`fields`) or an existing record's reference
(`existingReference`), never the values sent.

| Code | When | Details |
|---|---|---|
| `INVALID_REQUEST` | A field breaks the rules below, or the terms give a schedule that does not reconcile | `fields`: the names, such as `principal`, `tenorMonths`, `amount`, or `schedule` |
| `IDEMPOTENCY_KEY_REUSED` | The key was used before with a different request | none |
| `ALREADY_BOOKED` | The tenant already has an account for this external reference, under another key | `existingReference`: the account number |
| `ACCOUNT_NOT_FOUND` | No account with that number exists for this tenant | none |
| `ALREADY_DISBURSED` | The account already has a disbursement, under another key | `existingReference`: the disbursement reference |

### Unavailable

An outage is thrown at once as `ServiceUnavailableError` with cause `outage`. A timeout
is not an answer at all: the call waits until the caller's signal aborts, then rejects
with the abort reason. The caller maps that to "unavailable, cause timeout". In both
cases nothing is stored, except in `timeout_after_commit` (see [Fault modes](#fault-modes)).

A create or disburse checks the caller's signal when it starts, before the fault mode is
applied, so an already-late call reports the deadline even in `outage`. It checks again
just before its transaction starts, which catches an abort raised after the call started
but before any write. If the signal has fired at either check, the call fails with its
reason and stores nothing.

Neither check covers a deadline that passes while the transaction waits on a racing row's
lock, because that wait is inside the transaction. A deadline that fires after the
transaction has started can still commit, as with any real core. So a core or
disbursement timeout means "outcome unknown: retry with the same key", never "failed".

### Quotes

A quote gives the figures a booking with the same terms would store, before anything is
booked. It runs the same schedule calculation as `createLoanAccount` (see
[The schedule rule](#the-schedule-rule)), valued at the current date in Asia/Manila. For
the same terms on the same day, the quote's interest, total of payments, processing fee,
value and maturity dates and every schedule line equal those of the account booked from
them. The quote's `valueDate` says which day it was priced on. A quote from an earlier day
has different due dates.

A quote stores nothing. It opens no transaction and writes no row, the idempotency ledger
included, so it needs no idempotency key. Repeating it has no effect.

Its reference is `SIM-QT-` followed by 16 lowercase hex characters: the first 16 of a
SHA-256 over the canonical terms (normalised as in the create fingerprint, see
[Idempotency](#idempotency)) and the value date. The same terms on the same day give the
same reference, and a different term or day gives another one. It is a label, not a key.
Nothing stores it or looks it up.

Invalid terms are refused with `INVALID_REQUEST`, naming each invalid term, or naming
`schedule` when the terms give a schedule that does not reconcile. This is the same as a
create request. For example, a principal of `"120000.001"` is refused naming `principal`.

A quote reads the fault mode once, like the other calls (see [Fault modes](#fault-modes)).
In `outage` it fails at once. In `timeout` and `timeout_after_commit` it waits until the
caller's signal aborts. `timeout_after_commit` behaves as `timeout` here, because a quote
has nothing to commit.

## The `core_sim` schema

The tables live in their own schema, `core_sim`, in the same database as the lending
tables. They have no foreign keys to the lending tables. The tenant and the external
reference are opaque values, the way a real core would hold the bank's own identifiers.

| Table | Holds | Keys and checks |
|---|---|---|
| `loan_accounts` | One row per account: the terms, interest, total of payments, processing fee, value and maturity dates. `account_number` is `SIM-LA-` and six digits from a sequence. | One account per tenant and idempotency key; one per tenant and external reference. Principal above zero, tenor 1 to 360, rates 0 to 100, total of payments equal to principal plus interest. |
| `schedule_lines` | One row per instalment: due date, instalment, principal part and interest part. | Primary key on account and instalment number. Instalment equals principal part plus interest part, and no part is negative. |
| `disbursements` | One row per disbursement: amount and time. `reference` is `SIM-DB-` and six digits from a sequence. | One disbursement per tenant and idempotency key, and one per loan account. Amount above zero and no more than the account's principal, checked by a `BEFORE INSERT` trigger (`disbursements_within_principal`). The tenant must match the account's: a foreign key on `(loan_account_id, tenant_id)`. |
| `processed_keys` | The idempotency ledger: service, tenant, key, a SHA-256 fingerprint of the request, and the account number or disbursement reference the key produced. | Primary key on service, tenant and key. The service is `core_banking` or `disbursement`. The fingerprint is 64 characters. |

Records are append-only. Each table has a trigger that refuses `UPDATE` and `DELETE` for
every database login, the owner included. The API connects as `whitebank_app`, which has
`SELECT` and `INSERT` on the four tables and `USAGE` on the two sequences, and nothing
else. It cannot update, delete or truncate.

Two limits follow from this:
- The database owner can still run `TRUNCATE`, because row triggers do not fire on it.
  The application never does. Only the tests empty these tables, and they do it with the
  owner login.
- A sequence is not rolled back. If a create or disbursement fails after its number was
  taken, the next account or reference skips that number.

## The schedule rule

The schedule follows ADR-001. The core calculates it, and the lending side never does (R7).
Creating an account and quoting use the same calculation.

- Interest is add-on: principal × monthly add-on rate (percent ÷ 100) × tenor in months.
  When the exact interest is not a whole number of centavos, it is rounded half-up to the
  centavo before the total is formed (ADR-001's 2026-11-28 amendment to R4, assumption 4a-1).
  Example: ₱20,001.25 over 6 months at 1.4% a month has exact interest ₱1,680.105, so
  interest is ₱1,680.11 and the total of payments is ₱21,681.36.
- Total of payments is principal plus interest.
- Processing fee is principal × fee rate (percent ÷ 100), rounded half-up to the centavo (R8).
- Instalments 1 to n−1 are the total of payments ÷ tenor, rounded half-up to the centavo.
  The last instalment is the total minus the sum of the others (R5).
- Principal parts follow the same rule, and each interest part is its instalment minus
  its principal part.
- Every schedule is checked (R6). Instalments must sum to the total of payments,
  principal parts to the principal, and interest parts to the interest, to the centavo.
  A negative part is refused too. A schedule that fails is never stored, and the create
  request is refused with `INVALID_REQUEST` naming `schedule`.

Worked example, ₱120,000.00 over 36 months at 1.6% a month and a 2% fee:

| Item | Amount |
|---|---|
| Interest | 69,120.00 |
| Total of payments | 189,120.00 |
| Instalments 1 to 35 | 5,253.33 |
| Instalment 36 | 5,253.45 |
| Principal parts | 35 × 3,333.33 and 3,333.45 |
| Each interest part | 1,920.00 |
| Processing fee | 2,400.00 |

Inputs are checked before any arithmetic:
- principal: a decimal string above zero, at most ₱1,000,000,000.00, at most two decimal places;
- monthly add-on and processing fee rates: decimal strings from 0 to 100, at most four decimal places;
- tenor: a whole number of months from 1 to 360.

Due dates (assumption 4a-2):
- the value date is the booking date in Asia/Manila, whatever the server's own time zone;
- instalment k is due on the value date plus k calendar months, on the same day of the
  month, or the last day of that month when it has fewer days;
- maturity is the last instalment's due date.
- There is no business-day adjustment and no grace period.

## Fault modes

Each service has one fault mode, held in memory. It starts as the value of its `SIM_*_MODE`
variable (see below). The mode applies to every call that starts while it is set. The
tenant administrator can change it while the API runs (unless the simulation controls are
off), and a restart returns it to the variable's value.

| Mode | Core banking | Disbursement | What the caller gets |
|---|---|---|---|
| `normal` | yes | yes | The answer. |
| `outage` | yes | yes | `ServiceUnavailableError`, cause `outage`, at once. Nothing stored. |
| `timeout` | yes | yes | No answer. The call fails when the caller's signal aborts. Nothing stored. |
| `timeout_after_commit` | yes | no | The account is stored, then no answer until the caller's signal aborts. |

Reads and quotes follow the mode too. In `outage`, a read or quote fails at once. In
`timeout` and `timeout_after_commit`, a read or quote waits until the caller's signal
aborts, and stores nothing.

The start-up modes come from two variables, read by `loadAppConfig` in `apps/api/src/config/app-config.ts`:

| Variable | Values | Default |
|---|---|---|
| `SIM_CORE_BANKING_MODE` | `normal`, `outage`, `timeout`, `timeout_after_commit` | `normal` |
| `SIM_DISBURSEMENT_MODE` | `normal`, `outage`, `timeout` | `normal` |

- Unset or blank means `normal`.
- Any other value stops the API from starting. The error names the variable and never
  prints the value. `SIM_DISBURSEMENT_MODE=timeout_after_commit` is refused for that reason:
  disbursement has no stored work to report after a commit.
- Both variables are set in `.env.example` (with the modes listed beside them) and passed
  to the `api` service in `compose.yaml`. Compose reads the shell or `.env` value first.
  For example, `SIM_DISBURSEMENT_MODE=outage docker compose up -d api` starts the API with
  disbursement in outage, and running the same command without the variable sets it back to `normal`.
- The tenant administrator changes a mode with `PUT /api/v1/admin/simulated-services/:service/mode`,
  from the admin console, only while the simulation controls are on (see
  [Removing the simulation controls](#removing-the-simulation-controls)). The change applies
  to calls that start after it is answered, and it is recorded with who made it, when, from
  and to, and the tenant. A mode can be changed only to one the service offers:
  `timeout_after_commit` is core banking's alone.
- The endpoint accepts at most 10 change requests per administrator within 60 seconds.
  Every change request from the tenant administrator counts, including one refused as
  invalid (404 or 422) and one that sets the mode already set. A request without a session
  or from another role is refused first (401 or 403) and does not count. A request over the limit
  gets 429 `TOO_MANY_MODE_CHANGES` with a `Retry-After` header, and changes and records
  nothing. The limit is kept in memory and counted in fixed 60-second windows.
- The database refuses a mode-change record whose administrator is not in the record's
  tenant. Migration `1796601600000-TieModeChangeActorToTenant` adds a composite foreign key
  on the administrator and the tenant. A start-up record has no user, so it is not checked.
- A restart returns every service to its `SIM_*_MODE` value. The API records that reset
  for each tenant, with the start-up configuration as its source and no user.
- The admin endpoint applies a change through the mode switch port after recording it.
  Tests may also call `SimulatedServiceFaults.setMode` directly, which the Nest container
  provides, to arrange a mode. Only tests call it directly: a direct call bypasses the
  record, so production changes go through the endpoint.

### `timeout_after_commit` and the safe retry

In `timeout_after_commit`, a create request stores the account, its lines and the ledger
row in one committed transaction. Then it waits for the caller's signal and never answers.
The caller sees a timeout, but the account exists.

The caller can then retry with the same idempotency key and the same request. Once the
mode is back to `normal`, the retry returns the account that was already stored, and no
second account or schedule is written. A retry made while the mode is still
`timeout_after_commit` also waits, because the wait is after the commit and applies to every call.

The disbursement's `timeout` stores nothing, so a retry after it is a first call. Its
safe retry is the same key again, as for any call.

## Removing the simulation controls

The admin console's mode switch and its record are simulation controls. Turn them off with
a setting, or remove them with the steps below. The simulated services stay either way.

### Switch them off without code

Set `SIM_CONTROLS_ENABLED=false` in `.env` (or in the shell) and restart the API. The setting
is read when the API starts.

- Blank or unset means on outside production, and off when `NODE_ENV=production`.
- `true` is refused when `NODE_ENV=production`. Any other value is refused in every
  environment. The error names the setting and never prints its value.
- A production host must set `NODE_ENV=production`. An unset `NODE_ENV` counts as
  development, which leaves the controls on. Setting `SIM_CONTROLS_ENABLED=false` as well is a
  second guard that does not depend on `NODE_ENV`.
- While the controls are off:
  - `GET /api/v1/admin/simulated-services`, `PUT /api/v1/admin/simulated-services/:service/mode`
    and `GET /api/v1/admin/simulated-services/mode-changes` answer 404 `NOT_FOUND` for every
    caller, staff included. That is the answer for any unknown path.
  - The admin console says "Simulation controls are off in this environment." in place of the
    service cards, and says that each simulated service still runs in the mode it was started
    with. It shows no top warning and no recent changes.
  - The simulated services keep running with their `SIM_*_MODE` start-up modes and their
    "Simulated" labels.
  - The mode-change record and its reset at start-up are unchanged.

### Remove the code

Do this as one change, once the setting has been off for as long as the demo needs. Grep for
each name before deleting it, because a later change may have moved it.

1. Delete these folders:
   - `apps/api/src/simulated-services/`: the admin controller and the mode-change throttler guard.
   - `packages/base/src/simulated-service-modes/`: the record module, service, entity,
     repository and DTO.
   - `apps/admin/app/(console)/_simulation/`: the admin section, its text and its scenario tests.
2. Remove the wiring:
   - `apps/api/src/app.module.ts`: the `SimulatedServiceModesModule` registration, the controller
     list entry and the `simulationControls` check, the `mode_change` throttler and the
     `ModeChangeThrottlerGuard` provider, and their imports.
   - `packages/base/src/index.ts`: the export of `./simulated-service-modes`.
   - `packages/base/src/database/database-config.ts`: the `SimulatedServiceModeChange` import and
     its entry in the entity list.
   - `packages/base/src/testing/test-database.ts`: `simulated_service_mode_changes` in the list of
     tables the tests empty.
   - `packages/core/src/api/simulated-service-modes.ts` and its export in
     `packages/core/src/api/index.ts`: the view types and the messages.
   - `packages/core/src/api/problem-codes.ts`: the `TooManyModeChanges` code and its
     `TOO_MANY_MODE_CHANGES` entry.
   - `packages/core/src/errors/domain-error.ts`: `TooManyModeChangesError` and its import of the
     messages.
   - `packages/contracts/src/simulated-service-modes.ts`: `SIMULATED_SERVICE_MODE_SWITCH` and
     `SimulatedServiceModeSwitch`. The file stays, because `FaultMode` and
     `SIMULATED_SERVICE_FAULT_MODES` are used by the adapters.
   - `apps/api/src/adapters/simulated-services.module.ts`: the switch provider and its export.
     `apps/api/src/adapters/simulated-service-faults.ts`: the `implements SimulatedServiceModeSwitch`
     clause. `apps/api/src/adapters/simulated-service-mode-switch.spec.ts`: delete.
   - `apps/api/src/config/app-config.ts`: `MODE_CHANGE_THROTTLE`, `SimulationControlsConfig`,
     the `simulationControls` field of `AppConfig` and its reading of `SIM_CONTROLS_ENABLED`.
     Remove `SIM_CONTROLS_ENABLED` from `.env.example` and `compose.yaml` as well.
   - `apps/admin/app/(console)/page.tsx`: the `_simulation` import, the two loaders and the section.
   - `apps/admin/lib/api-client.ts` and `apps/admin/lib/api-client.test.ts`: the three
     simulated-service calls and their schemas.
   - `apps/api/src/auth/sign-in-throttler.guard.spec.ts`: the `MODE_CHANGE_THROTTLE` import and
     the `mode_change` cases. In `apps/api/src/auth/sign-in-throttler.guard.ts`, reword the comment
     that uses `mode_change` as its example of another throttler.
   - `apps/admin/app/(console)/page.test.tsx`: the mocks and imports of `getSimulatedServices` and
     `getSimulatedServiceModeChanges`, and the `beforeEach` resets that use them.
   - AIM-30's own tests and wiring: delete `apps/api/src/config/simulation-controls-config.scenarios.spec.ts`
     and `apps/api/test/simulation-controls-scenarios.e2e-spec.ts`.
   - `apps/api/src/adapters/simulated-service-names.spec.ts`: delete it. It checks that the core
     view types and the base provider names agree with contracts, and both go with this removal.
   - `apps/admin/app/api-unavailable.test.tsx` and `apps/admin/app/session-flow.test.tsx`: remove
     the queued responses for the simulated services and mode-changes calls. Remove the `SIM_CONTROLS_ENABLED`
     pin in `apps/api/test/support/test-app.ts` and the `SIM_CONTROLS_ENABLED: ''` entries in
     `apps/api/test/route-access.e2e-spec.ts`.
   - Tests: delete `apps/api/test/simulated-service-modes.e2e-spec.ts`,
     `apps/api/test/simulated-service-modes-failure-demo.e2e-spec.ts`,
     `apps/api/test/simulated-service-modes-rate-limit.e2e-spec.ts` and
     `packages/core/src/api/simulated-service-modes.spec.ts`. Remove the three admin rows in
     `apps/api/test/api-versioning.e2e-spec.ts`, the simulated-service block in
     `apps/api/test/access.e2e-spec.ts`, the cases that name the code in
     `packages/core/src/api/api.spec.ts`, `packages/core/src/errors/domain-error.spec.ts` and
     `packages/core/src/http/problem-details.filter.spec.ts`, and the switch block in
     `packages/contracts/src/simulated-service-modes.spec.ts`.
   - `openspec/specs/role-access/spec.md`: the three admin rows of the table. Change it through a
     spec change, not by hand.
   - `openspec/specs/simulated-service-modes/spec.md`: remove the capability through an OpenSpec
     change, not by hand.
   - `README.md`: the three `/admin/simulated-services` rows of the API table and the paragraph
     after it, the `SIM_CONTROLS_ENABLED` row of the variables table, the "Switching a mode while
     the API runs" section, and the failure demo's sentence that it needs the controls on.
3. Drop the table with a new migration. Add a migration in `packages/base/src/migrations/` that
   runs `DROP TABLE simulated_service_mode_changes` and then
   `ALTER TABLE staff_users DROP CONSTRAINT staff_users_id_tenant_key`, and list it in
   `packages/base/src/migrations/index.ts`. The table goes first, because its composite foreign
   key depends on that constraint. Dropping the table deletes its rows, so export them first if a
   demo needs them. Keep the two applied migrations, `1796515200000-AddSimulatedServiceModeChanges.ts`
   and `1796601600000-TieModeChangeActorToTenant.ts`. An applied migration is never edited or deleted.
   Their database specs, `packages/base/src/migrations/simulated-service-mode-changes.db.spec.ts` and
   `packages/base/src/migrations/tie-mode-change-actor-to-tenant.db.spec.ts`, query the table on the
   fully migrated test database, so they fail once the drop migration lands. Delete them, or rewrite
   them to assert that the table is gone, in the same change as the drop migration.

### What stays, and why

- The simulated services in `apps/api/src/adapters/` (credit bureau, KYC/AML, e-signature, core
  banking and disbursement) stay. The lending flow still needs simulated providers, and each one
  sits behind its own interface with a failure trigger.
- The `SIM_*_MODE` variables, `SimulatedServiceFaults` and `simulated-fault.ts` stay. They set
  each service's start-up fault mode, which is that failure trigger.
- The `forbid_update_delete` function stays. Other tables use it.

## Idempotency

Create and disburse both take an idempotency key, a UUID the caller keeps across retries
of the same booking. The rules:

- **Same key, same request:** the first result is returned. Nothing is stored twice, even
  when two identical requests arrive at the same moment.
- **Same key, different request:** refused with `IDEMPOTENCY_KEY_REUSED`, and nothing is stored.
  The request is compared by a fingerprint, not by the text sent:
  - a create request compares principal, tenor, both rates (to four places), external
    reference and borrower reference;
  - a disburse request compares the account number, the amount and the destination account.
  - Amounts compare by value, so `"120000"` and `"120000.00"` are the same request. The
    tenant and the key are not part of the fingerprint.
- **One account per external reference:** a new key for an external reference that already
  has an account is refused with `ALREADY_BOOKED`, carrying the existing account number.
- **One disbursement per account:** a new key for an account that is already disbursed is
  refused with `ALREADY_DISBURSED`, carrying the existing reference.

The database enforces the uniqueness rules, not only the code: the ledger row and the
record's own unique keys are written in the same transaction. The amount-against-principal
check is in the adapter, before the insert, and a database trigger repeats it, so even a
direct INSERT cannot store a disbursement above its account's principal. When two requests
race, the loser's insert fails on a unique key and the adapter reads the winner's result once, outside the failed
transaction. The same key gets the winner's result, and a different key gets `ALREADY_BOOKED`
or `ALREADY_DISBURSED`.

## Assumptions

These are numbered within this slice. The design notes (AIM-21) give the final numbers.

- **4a-1:** Interest that is not a whole number of centavos is rounded half-up before the
  total of payments is formed (ADR-001's 2026-11-28 amendment to R4).
- **4a-2:** The value date is the booking date in Asia/Manila. Instalments fall due monthly
  on the same day of the month, clamped to the month's end. There is no business-day
  adjustment and no grace period.
- **4a-3:** The simulated core allows one loan account per external reference and one
  disbursement per account. Partial or split disbursements are not supported.
- **4a-4:** The disbursement service pays the amount it is given, up to the principal. Net
  or gross proceeds (A-2) is decided by the lending side in slice 4b.
- **4a-5:** The core's records live in a separate `core_sim` schema in the same database,
  with no foreign keys to lending tables. A real core would be a separate system; the
  shared database is a demo simplification.

## Not in this slice

- **More than one API instance:** each instance holds its own live mode in memory, and
  modes are global, not per tenant. A second instance would need a shared store
  (ADR-006, R2 and R5).
